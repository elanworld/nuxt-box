import { mkdirSync } from 'node:fs'
import { createError } from 'h3'
import { Pool } from 'pg'
import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite'
import { PGlite } from '@electric-sql/pglite'
import { createCloudSqlPool } from '../../../src/db/index'
import * as schema from '../schema'
import {
  getCloudSqlConfig,
  getDatabaseSslConfig,
  getDatabaseUrl,
  getDevTestDatabaseDir,
  resolveDatabaseTarget,
} from '../../utils/config'
import { runSafePostgresMigrations, type SqlExecutor } from '../migration-engine'

export type AppPostgresDb = NodePgDatabase<typeof schema> | PgliteDatabase<typeof schema>

export type DatabaseErrorCategory = 'tls' | 'network' | 'auth' | 'migration' | 'config' | 'unknown'

export interface ClassifiedDatabaseError {
  category: DatabaseErrorCategory
  code: string
  reason: string
}

interface DbRuntimeHandle {
  mode: 'cloudsql' | 'postgres' | 'dev-pglite'
  db: AppPostgresDb
  executor: SqlExecutor
  close: () => Promise<void>
}

let handlePromise: Promise<DbRuntimeHandle> | null = null

export function redactSensitiveText(input: string): string {
  return input
    .replace(/postgres(?:ql)?:\/\/[^\s'"]+/gi, 'postgresql://<REDACTED>')
    .replace(/\/app\/cloudsql\/[^\s'"]+/gi, '/app/cloudsql/<REDACTED_INSTANCE>')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '<REDACTED_IP>')
    .replace(/([a-z0-9-]+\.)+(?!conf\b)[a-z]{2,}(?::\d+)?/gi, '<REDACTED_HOST>')
}

export function classifyDatabaseError(err: unknown): ClassifiedDatabaseError {
  const obj = (err && typeof err === 'object' ? err : {}) as {
    code?: string
    message?: string
    phase?: string
    statusCode?: number
  }
  const rawCode = typeof obj.code === 'string' ? obj.code : ''
  const rawMessage = typeof obj.message === 'string' ? obj.message : String(err)
  const lower = rawMessage.toLowerCase()

  if (obj.phase === 'migration') {
    return {
      category: 'migration',
      code: rawCode || 'MIGRATION_FAILED',
      reason: redactSensitiveText(rawMessage),
    }
  }

  if (lower.includes('database_url is required') || lower.includes('database connection is required')) {
    return {
      category: 'config',
      code: 'MISSING_DATABASE_CONFIG',
      reason: 'Database connection (SQL_* or DATABASE_URL) is not configured in production',
    }
  }

  if (lower.includes('does not support ssl')) {
    return {
      category: 'tls',
      code: 'TLS_NOT_SUPPORTED',
      reason: 'PostgreSQL server rejected TLS/SSL negotiation (server has ssl=off while client requires TLS)',
    }
  }

  if (
    /^(DEPTH_ZERO_SELF_SIGNED_CERT|SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_VERIFY_LEAF_SIGNATURE|CERT_HAS_EXPIRED|ERR_TLS_CERT_ALTNAME_INVALID|UNABLE_TO_GET_ISSUER_CERT_LOCALLY)$/.test(
      rawCode,
    )
    || lower.includes('certificate')
    || lower.includes('ssl')
    || lower.includes('tls')
  ) {
    return {
      category: 'tls',
      code: rawCode || 'TLS_HANDSHAKE_FAILED',
      reason: redactSensitiveText(rawMessage),
    }
  }

  if (
    /^(28P01|28000|3D000|42501)$/.test(rawCode)
    || lower.includes('password authentication failed')
    || lower.includes('no pg_hba.conf entry')
    || lower.includes('role ')
  ) {
    return {
      category: 'auth',
      code: rawCode || 'PG_AUTH_FAILED',
      reason: redactSensitiveText(rawMessage),
    }
  }

  if (
    /^(ECONNREFUSED|ETIMEDOUT|ENOTFOUND|EHOSTUNREACH|ENETUNREACH|ECONNRESET|EPIPE)$/.test(rawCode)
    || lower.includes('timeout')
    || lower.includes('connection terminated')
  ) {
    return {
      category: 'network',
      code: rawCode || 'NETWORK_ERROR',
      reason: redactSensitiveText(rawMessage),
    }
  }

  return {
    category: 'unknown',
    code: rawCode || 'DB_ERROR',
    reason: redactSensitiveText(rawMessage),
  }
}

async function initPostgresHandle(): Promise<DbRuntimeHandle> {
  const target = resolveDatabaseTarget()

  if (target === 'cloudsql') {
    const cloudSqlConfig = getCloudSqlConfig()
    if (!cloudSqlConfig) {
      throw createError({
        statusCode: 503,
        statusMessage: 'Database connection is required in production',
      })
    }

    // Cloud SQL uses discrete SQL_* parameters via pg.Pool Object Method.
    // Keep connection strictly lazy (no eager SELECT 1 probe or startup DDL, since
    // runtime SQL_USER is data read/write only and Developer Edition scales to zero).
    const pool = createCloudSqlPool(cloudSqlConfig)
    const executor: SqlExecutor = {
      async query<T extends Record<string, unknown> = Record<string, unknown>>(
        sqlText: string,
        params?: unknown[],
      ) {
        const result = await pool.query(sqlText, params)
        return { rows: result.rows as T[] }
      },
    }

    const db = drizzlePg(pool, { schema })
    return {
      mode: 'cloudsql',
      db,
      executor,
      close: async () => {
        await pool.end()
      },
    }
  }

  if (target === 'database-url') {
    const databaseUrl = getDatabaseUrl()
    if (databaseUrl) {
      const ssl = getDatabaseSslConfig(databaseUrl)
      const pool = new Pool({
        connectionString: databaseUrl,
        ssl,
        max: 10,
        idleTimeoutMillis: 30_000,
        connectionTimeoutMillis: 10_000,
      })

      pool.on('error', (err) => {
        const classified = classifyDatabaseError(err)
        console.error(`[db] Idle pool error (${classified.category}/${classified.code}): ${classified.reason}`)
      })

      const executor: SqlExecutor = {
        async query<T extends Record<string, unknown> = Record<string, unknown>>(
          sqlText: string,
          params?: unknown[],
        ) {
          const result = await pool.query(sqlText, params)
          return { rows: result.rows as T[] }
        },
      }

      // Verify connectivity/TLS/auth first before running migrations so errors classify cleanly
      try {
        await executor.query('SELECT 1 AS ok')
      } catch (err) {
        await pool.end().catch(() => {})
        const classified = classifyDatabaseError(err)
        console.error(`[db] Connection failed (${classified.category}/${classified.code}): ${classified.reason}`)
        throw err
      }

      try {
        await runSafePostgresMigrations(executor, {
          failOnDangerous: false,
        })
      } catch (err) {
        await pool.end().catch(() => {})
        const tagged = Object.assign(err instanceof Error ? err : new Error(String(err)), { phase: 'migration' })
        const classified = classifyDatabaseError(tagged)
        console.error(`[db] Auto-migration failed (${classified.category}/${classified.code}): ${classified.reason}`)
        throw tagged
      }

      const db = drizzlePg(pool, { schema })
      return {
        mode: 'postgres',
        db,
        executor,
        close: async () => {
          await pool.end()
        },
      }
    }
  }

  // Production MUST strictly require Cloud SQL (SQL_*) or DATABASE_URL and never fall back to PGlite.
  if (target === 'missing-production-config') {
    throw createError({
      statusCode: 503,
      statusMessage: 'Database connection is required in production',
    })
  }

  // Development / test fallback isolated PostgreSQL database (PGlite WASM)
  const dataDir = getDevTestDatabaseDir()
  if (dataDir !== 'memory://') {
    mkdirSync(dataDir, { recursive: true })
  }
  const pglite = dataDir === 'memory://' ? new PGlite() : new PGlite(dataDir)
  await pglite.waitReady

  const executor: SqlExecutor = {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(
      sqlText: string,
      params?: unknown[],
    ) {
      const result = await pglite.query(sqlText, params)
      return { rows: result.rows as T[] }
    },
  }

  await runSafePostgresMigrations(executor, {
    failOnDangerous: false,
  })

  console.info(`[db] Development preview using isolated PGlite PostgreSQL test database (${dataDir})`)

  const db = drizzlePglite(pglite, { schema })
  return {
    mode: 'dev-pglite',
    db,
    executor,
    close: async () => {
      await pglite.close()
    },
  }
}

export async function getPostgresHandle(): Promise<DbRuntimeHandle> {
  if (!handlePromise) {
    handlePromise = initPostgresHandle().catch((err) => {
      handlePromise = null
      throw err
    })
  }
  return handlePromise
}

export async function usePostgresDb(): Promise<AppPostgresDb> {
  const handle = await getPostgresHandle()
  return handle.db
}

export async function closePostgresHandle(): Promise<void> {
  if (!handlePromise) return
  const current = handlePromise
  handlePromise = null
  try {
    const handle = await current
    await handle.close()
  } catch {
    // Ignore close errors during shutdown
  }
}
