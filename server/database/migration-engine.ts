import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { getTableConfig, type PgTable } from 'drizzle-orm/pg-core'
import { tasks, taskUpdates } from './schema'
import {
  classifySqlStatement,
  diffLiveSchemaAgainstExpected,
  splitSqlStatements,
  type ClassifiedStatement,
  type DangerousSchemaDrift,
  type ExpectedColumnSpec,
  type ExpectedForeignKeySpec,
  type ExpectedIndexSpec,
  type ExpectedTableSpec,
  type LiveColumnInfo,
} from './migration-safety'

export interface SqlExecutor {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    sqlText: string,
    params?: unknown[],
  ): Promise<{ rows: T[] }>
}

export interface MigrationRunOptions {
  dryRun?: boolean
  confirmDangerous?: boolean
  migrationsDir?: string
  failOnDangerous?: boolean
  expectedTables?: ExpectedTableSpec[]
}

export interface MigrationRunReport {
  appliedSafeCount: number
  appliedDangerousCount: number
  appliedStatements: string[]
  pendingDangerousFiles: Array<{ file: string; statements: ClassifiedStatement[] }>
  schemaDrifts: DangerousSchemaDrift[]
  safeSchemaStatements: string[]
}

const MIGRATION_ADVISORY_LOCK_KEY = 728194623

const SCHEMA_TABLES: PgTable[] = [tasks, taskUpdates]

function formatDefaultSql(col: {
  default?: unknown
  defaultFn?: unknown
  hasDefault?: boolean
  getSQLType(): string
}): string | undefined {
  if (!col.hasDefault) {
    return undefined
  }
  const value = col.default
  if (value === undefined) {
    // e.g. defaultNow() is represented as a SQL object on `default` in Drizzle pg-core
    return undefined
  }
  if (value && typeof value === 'object' && 'queryChunks' in (value as Record<string, unknown>)) {
    const chunks = (value as { queryChunks?: Array<{ value?: string[] }> }).queryChunks ?? []
    const raw = chunks
      .map((chunk) => (Array.isArray(chunk?.value) ? chunk.value.join('') : ''))
      .join('')
      .trim()
    if (raw) {
      return raw
    }
  }
  const sqlType = col.getSQLType().toLowerCase()
  if (sqlType === 'jsonb') {
    return `'${JSON.stringify(value).replace(/'/g, "''")}'::jsonb`
  }
  if (sqlType === 'json') {
    return `'${JSON.stringify(value).replace(/'/g, "''")}'::json`
  }
  if (typeof value === 'string') {
    return `'${value.replace(/'/g, "''")}'`
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  return undefined
}

export function extractExpectedTablesFromSchema(tables: PgTable[] = SCHEMA_TABLES): ExpectedTableSpec[] {
  return tables.map((table) => {
    const cfg = getTableConfig(table)

    const columns: ExpectedColumnSpec[] = cfg.columns.map((col) => ({
      name: col.name,
      sqlType: col.getSQLType(),
      notNull: col.notNull,
      primaryKey: col.primary,
      defaultSql: formatDefaultSql(col as unknown as Parameters<typeof formatDefaultSql>[0]),
    }))

    const foreignKeys: ExpectedForeignKeySpec[] = cfg.foreignKeys.map((fk) => {
      const ref = fk.reference()
      return {
        columns: ref.columns.map((c) => c.name),
        foreignTable: getTableConfig(ref.foreignTable).name,
        foreignColumns: ref.foreignColumns.map((c) => c.name),
        onDelete: fk.onDelete,
        onUpdate: fk.onUpdate,
      }
    })

    const indexes: ExpectedIndexSpec[] = cfg.indexes.map((idx) => ({
      name: idx.config.name || `${cfg.name}_idx`,
      columns: idx.config.columns
        .map((c) => ('name' in c && typeof c.name === 'string' ? c.name : ''))
        .filter(Boolean),
      unique: Boolean(idx.config.unique),
    }))

    return {
      name: cfg.name,
      columns,
      foreignKeys,
      indexes,
    }
  })
}

function sha256(content: string): string {
  return createHash('sha256').update(content).digest('hex')
}

async function ensureMigrationsTable(executor: SqlExecutor): Promise<void> {
  await executor.query(`
    CREATE TABLE IF NOT EXISTS "_app_schema_migrations" (
      "id" text PRIMARY KEY,
      "name" text NOT NULL UNIQUE,
      "checksum" text NOT NULL,
      "kind" text NOT NULL,
      "applied_at" timestamp with time zone NOT NULL DEFAULT now()
    )
  `)
}

async function readLiveSchema(executor: SqlExecutor): Promise<{
  tables: string[]
  columns: LiveColumnInfo[]
  indexes: string[]
}> {
  const tablesRes = await executor.query<{ table_name: string }>(`
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  `)

  const colsRes = await executor.query<{
    table_name: string
    column_name: string
    data_type: string
    udt_name: string
    is_nullable: string
    column_default: string | null
  }>(`
    SELECT table_name, column_name, data_type, udt_name, is_nullable, column_default
    FROM information_schema.columns
    WHERE table_schema = 'public'
    ORDER BY table_name, ordinal_position
  `)

  const idxRes = await executor.query<{ indexname: string }>(`
    SELECT indexname
    FROM pg_indexes
    WHERE schemaname = 'public'
    ORDER BY indexname
  `)

  return {
    tables: tablesRes.rows.map((r) => String(r.table_name)),
    columns: colsRes.rows.map((r) => ({
      tableName: String(r.table_name),
      columnName: String(r.column_name),
      dataType: String(r.data_type),
      udtName: String(r.udt_name),
      isNullable: String(r.is_nullable).toUpperCase() === 'YES',
      columnDefault: r.column_default ? String(r.column_default) : null,
    })),
    indexes: idxRes.rows.map((r) => String(r.indexname)),
  }
}

function loadSqlMigrationFiles(migrationsDir: string): Array<{ name: string; content: string; statements: ClassifiedStatement[] }> {
  if (!existsSync(migrationsDir)) {
    return []
  }
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort()

  return files.map((file) => {
    const content = readFileSync(resolve(migrationsDir, file), 'utf8')
    const statements = splitSqlStatements(content).map(classifySqlStatement)
    return { name: file, content, statements }
  })
}

export async function runSafePostgresMigrations(
  executor: SqlExecutor,
  options: MigrationRunOptions = {},
): Promise<MigrationRunReport> {
  const dryRun = Boolean(options.dryRun)
  const confirmDangerous = Boolean(options.confirmDangerous) && process.env.CONFIRM_DANGEROUS_MIGRATIONS === 'true'
  const migrationsDir = options.migrationsDir ?? resolve(process.cwd(), 'drizzle')
  const expectedTables = options.expectedTables ?? extractExpectedTablesFromSchema()

  const report: MigrationRunReport = {
    appliedSafeCount: 0,
    appliedDangerousCount: 0,
    appliedStatements: [],
    pendingDangerousFiles: [],
    schemaDrifts: [],
    safeSchemaStatements: [],
  }

  await executor.query('BEGIN')
  try {
    // Prevent concurrent Cloud Run cold starts from racing migrations
    try {
      await executor.query(`SELECT pg_advisory_xact_lock(${MIGRATION_ADVISORY_LOCK_KEY})`)
    } catch {
      // Advisory lock may be unavailable in minimal mock environments
    }

    await ensureMigrationsTable(executor)

    const appliedRes = await executor.query<{ name: string }>('SELECT name FROM "_app_schema_migrations"')
    const appliedNames = new Set(appliedRes.rows.map((r) => String(r.name)))

    // Step 1: Evaluate Drizzle-generated SQL migration files
    const sqlFiles = loadSqlMigrationFiles(migrationsDir)
    for (const file of sqlFiles) {
      if (appliedNames.has(file.name)) {
        continue
      }

      const dangerousStmts = file.statements.filter((s) => s.safety === 'dangerous')
      if (dangerousStmts.length > 0 && !confirmDangerous) {
        report.pendingDangerousFiles.push({ file: file.name, statements: dangerousStmts })
        continue
      }

      if (!dryRun) {
        for (const stmt of file.statements) {
          await executor.query(stmt.sql)
          report.appliedStatements.push(stmt.sql)
          if (stmt.safety === 'dangerous') {
            report.appliedDangerousCount++
          } else {
            report.appliedSafeCount++
          }
        }
        await executor.query(
          'INSERT INTO "_app_schema_migrations" ("id", "name", "checksum", "kind") VALUES ($1, $2, $3, $4)',
          [
            `file:${file.name}`,
            file.name,
            sha256(file.content),
            dangerousStmts.length > 0 ? 'confirmed-dangerous' : 'safe-file',
          ],
        )
      } else {
        for (const stmt of file.statements) {
          if (stmt.safety === 'safe') {
            report.safeSchemaStatements.push(stmt.sql)
          }
        }
      }
    }

    // Step 2: Live schema diff against Drizzle schema.ts for automatic safe additive sync
    const live = await readLiveSchema(executor)
    const diff = diffLiveSchemaAgainstExpected(expectedTables, live.tables, live.columns, live.indexes)
    report.schemaDrifts.push(...diff.dangerousChanges)

    for (const stmt of diff.safeStatements) {
      report.safeSchemaStatements.push(stmt.sql)
      if (!dryRun) {
        await executor.query(stmt.sql)
        report.appliedStatements.push(stmt.sql)
        report.appliedSafeCount++
      }
    }

    if (!dryRun && diff.safeStatements.length > 0) {
      const combined = diff.safeStatements.map((s) => s.sql).join(';\n')
      const checksum = sha256(combined)
      const syncName = `auto-sync-${checksum.slice(0, 12)}`
      if (!appliedNames.has(syncName)) {
        await executor.query(
          'INSERT INTO "_app_schema_migrations" ("id", "name", "checksum", "kind") VALUES ($1, $2, $3, $4) ON CONFLICT ("name") DO NOTHING',
          [`sync:${checksum.slice(0, 12)}`, syncName, checksum, 'safe-auto-sync'],
        )
      }
    }

    await executor.query(dryRun ? 'ROLLBACK' : 'COMMIT')
  } catch (err) {
    await executor.query('ROLLBACK').catch(() => {})
    throw err
  }

  const hasBlockedDangerous = report.pendingDangerousFiles.length > 0 || report.schemaDrifts.length > 0
  if (hasBlockedDangerous) {
    console.warn(
      '[db:migrate] Blocked dangerous schema operations (require explicit confirmation via CONFIRM_DANGEROUS_MIGRATIONS=true npm run db:migrate -- --confirm-dangerous):',
      JSON.stringify({
        pendingDangerousFiles: report.pendingDangerousFiles.map((f) => ({
          file: f.file,
          reasons: f.statements.map((s) => ({ reason: s.reason, sql: s.sql })),
        })),
        schemaDrifts: report.schemaDrifts,
      }),
    )
    if (options.failOnDangerous) {
      throw new Error('Dangerous schema changes detected and require explicit confirmation.')
    }
  }

  return report
}
