#!/usr/bin/env tsx
import { Pool } from 'pg'
import { PGlite } from '@electric-sql/pglite'
import { mkdirSync } from 'node:fs'
import { getDatabaseSslConfig, getDatabaseUrl, getDevTestDatabaseDir, isProductionRuntime } from '../server/utils/config'
import { runSafePostgresMigrations, type SqlExecutor } from '../server/database/migration-engine'

const args = new Set(process.argv.slice(2))
const dryRun = args.has('--dry-run')
const confirmDangerous = args.has('--confirm-dangerous')

async function main() {
  const sqlHost = process.env.SQL_HOST?.trim()
  const sqlDbName = process.env.SQL_DB_NAME?.trim()
  const sqlAdminUser = process.env.SQL_ADMIN_USER?.trim()
  const sqlAdminPassword = process.env.SQL_ADMIN_PASSWORD
  const databaseUrl = getDatabaseUrl()

  if (confirmDangerous && process.env.CONFIRM_DANGEROUS_MIGRATIONS !== 'true') {
    console.error(
      'Refusing dangerous migration: set CONFIRM_DANGEROUS_MIGRATIONS=true together with --confirm-dangerous.',
    )
    process.exit(2)
  }

  let executor: SqlExecutor
  let close: () => Promise<void>

  if (sqlHost && sqlDbName && sqlAdminUser && sqlAdminPassword) {
    const pool = new Pool({
      host: sqlHost,
      user: sqlAdminUser,
      password: sqlAdminPassword,
      database: sqlDbName,
      ssl: false,
    })
    executor = {
      async query<T extends Record<string, unknown> = Record<string, unknown>>(sqlText: string, params?: unknown[]) {
        const res = await pool.query(sqlText, params)
        return { rows: res.rows as T[] }
      },
    }
    close = async () => {
      await pool.end()
    }
  } else if (databaseUrl) {
    const pool = new Pool({
      connectionString: databaseUrl,
      ssl: getDatabaseSslConfig(databaseUrl),
    })
    executor = {
      async query<T extends Record<string, unknown> = Record<string, unknown>>(sqlText: string, params?: unknown[]) {
        const res = await pool.query(sqlText, params)
        return { rows: res.rows as T[] }
      },
    }
    close = async () => {
      await pool.end()
    }
  } else {
    if (isProductionRuntime()) {
      console.error('SQL_* or DATABASE_URL is required in production.')
      process.exit(1)
    }
    const dir = getDevTestDatabaseDir()
    if (dir !== 'memory://') {
      mkdirSync(dir, { recursive: true })
    }
    const pglite = dir === 'memory://' ? new PGlite() : new PGlite(dir)
    await pglite.waitReady
    executor = {
      async query<T extends Record<string, unknown> = Record<string, unknown>>(sqlText: string, params?: unknown[]) {
        const res = await pglite.query(sqlText, params)
        return { rows: res.rows as T[] }
      },
    }
    close = async () => {
      await pglite.close()
    }
  }

  try {
    const report = await runSafePostgresMigrations(executor, {
      dryRun,
      confirmDangerous,
      failOnDangerous: false,
    })

    console.log(JSON.stringify({ dryRun, confirmDangerous, ...report }, null, 2))

    const hasPendingDangerous = report.pendingDangerousFiles.length > 0 || report.schemaDrifts.length > 0
    if (hasPendingDangerous && !confirmDangerous) {
      console.error(
        'Dangerous schema operations were NOT auto-executed. Review above plan and run with CONFIRM_DANGEROUS_MIGRATIONS=true npm run db:migrate -- --confirm-dangerous if intended.',
      )
      process.exitCode = 2
    }
  } finally {
    await close()
  }
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
