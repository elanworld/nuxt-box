import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import {
  classifySqlStatement,
  diffLiveSchemaAgainstExpected,
  splitSqlStatements,
} from './migration-safety'
import { extractExpectedTablesFromSchema, runSafePostgresMigrations, type SqlExecutor } from './migration-engine'

test('classifySqlStatement allows safe additive DDL and blocks destructive DDL', () => {
  assert.equal(
    classifySqlStatement('CREATE TABLE IF NOT EXISTS "tasks" ("id" text PRIMARY KEY)').safety,
    'safe',
  )
  assert.equal(
    classifySqlStatement('CREATE INDEX IF NOT EXISTS "tasks_status_idx" ON "tasks" ("status")').safety,
    'safe',
  )
  assert.equal(
    classifySqlStatement('ALTER TABLE "tasks" ADD COLUMN IF NOT EXISTS "note" text').safety,
    'safe',
  )
  assert.equal(
    classifySqlStatement('ALTER TABLE "tasks" ADD COLUMN "priority" text NOT NULL DEFAULT \'medium\'').safety,
    'safe',
  )

  // Dangerous operations MUST be flagged as dangerous
  assert.equal(classifySqlStatement('DROP TABLE "tasks"').reason, 'DROP_TABLE')
  assert.equal(classifySqlStatement('ALTER TABLE "tasks" DROP COLUMN "priority"').reason, 'DROP_COLUMN')
  assert.equal(
    classifySqlStatement('ALTER TABLE "tasks" ALTER COLUMN "priority" TYPE integer USING priority::integer').reason,
    'ALTER_COLUMN_TYPE',
  )
  assert.equal(classifySqlStatement('TRUNCATE TABLE "tasks"').reason, 'TRUNCATE_TABLE')
  assert.equal(
    classifySqlStatement('ALTER TABLE "tasks" ADD COLUMN "mandatory" text NOT NULL').reason,
    'ADD_NOT_NULL_COLUMN_WITHOUT_DEFAULT',
  )
})

test('splitSqlStatements handles Drizzle statement breakpoints and quoted semicolons', () => {
  const sql = `
    CREATE TABLE "a" ("id" text DEFAULT 'x;y');
    --> statement-breakpoint
    CREATE INDEX "a_idx" ON "a" ("id");
  `
  const parts = splitSqlStatements(sql)
  assert.equal(parts.length, 2)
  assert.match(parts[0], /DEFAULT 'x;y'/)
  assert.match(parts[1], /CREATE INDEX/)
})

test('runSafePostgresMigrations auto-creates tables/columns safely and blocks dangerous DDL without confirmation', async () => {
  const pglite = new PGlite()
  await pglite.waitReady
  const tempMigrationsDir = mkdtempSync(join(tmpdir(), 'nuxt-box-mig-'))

  const executor: SqlExecutor = {
    async query<T extends Record<string, unknown> = Record<string, unknown>>(sqlText: string, params?: unknown[]) {
      const res = await pglite.query(sqlText, params)
      return { rows: res.rows as T[] }
    },
  }

  try {
    // 1. Initial empty DB -> automatically creates tasks, task_updates, and indexes from Drizzle schema
    const firstReport = await runSafePostgresMigrations(executor, {
      migrationsDir: tempMigrationsDir,
    })
    assert.ok(firstReport.appliedSafeCount >= 5)
    assert.equal(firstReport.schemaDrifts.length, 0)

    // 2. Simulate an older schema missing an additive column by creating a fresh expected table with an extra column
    const extendedTables = extractExpectedTablesFromSchema().map((t) =>
      t.name === 'tasks'
        ? {
            ...t,
            columns: [
              ...t.columns,
              { name: 'archived_note', sqlType: 'text', notNull: false },
            ],
          }
        : t,
    )
    const addColReport = await runSafePostgresMigrations(executor, {
      migrationsDir: tempMigrationsDir,
      expectedTables: extendedTables,
    })
    assert.equal(addColReport.appliedSafeCount, 1)

    // Verify column was actually added in PostgreSQL
    const colCheck = await executor.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'tasks' AND column_name = 'archived_note'`,
    )
    assert.equal(colCheck.rows.length, 1)

    // 3. Re-running with base schema (without archived_note) detects DROP_COLUMN drift and NEVER auto-drops it!
    const driftReport = await runSafePostgresMigrations(executor, {
      migrationsDir: tempMigrationsDir,
    })
    assert.equal(driftReport.schemaDrifts.length, 1)
    assert.equal(driftReport.schemaDrifts[0].reason, 'DROP_COLUMN')
    assert.equal(driftReport.schemaDrifts[0].columnName, 'archived_note')

    const stillExists = await executor.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_name = 'tasks' AND column_name = 'archived_note'`,
    )
    assert.equal(stillExists.rows.length, 1, 'Column MUST NOT be auto-dropped')

    // 4. Dangerous SQL file in drizzle dir is blocked without confirmation
    writeFileSync(
      join(tempMigrationsDir, '9999_drop_archived_note.sql'),
      'ALTER TABLE "tasks" DROP COLUMN "archived_note";\n',
    )
    const blockedReport = await runSafePostgresMigrations(executor, {
      migrationsDir: tempMigrationsDir,
    })
    assert.equal(blockedReport.pendingDangerousFiles.length, 1)
    assert.equal(blockedReport.appliedDangerousCount, 0)

    // 5. Explicit confirmation executes the dangerous migration file
    process.env.CONFIRM_DANGEROUS_MIGRATIONS = 'true'
    try {
      const confirmedReport = await runSafePostgresMigrations(executor, {
        migrationsDir: tempMigrationsDir,
        confirmDangerous: true,
      })
      assert.equal(confirmedReport.appliedDangerousCount, 1)
      const afterConfirm = await executor.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns WHERE table_name = 'tasks' AND column_name = 'archived_note'`,
      )
      assert.equal(afterConfirm.rows.length, 0)
    } finally {
      delete process.env.CONFIRM_DANGEROUS_MIGRATIONS
    }
  } finally {
    rmSync(tempMigrationsDir, { recursive: true, force: true })
    await pglite.close()
  }
})

test('diffLiveSchemaAgainstExpected flags column type changes as dangerous', () => {
  const expected = extractExpectedTablesFromSchema()
  const plan = diffLiveSchemaAgainstExpected(
    expected,
    ['tasks', 'task_updates'],
    [
      { tableName: 'tasks', columnName: 'id', dataType: 'text', udtName: 'text', isNullable: false, columnDefault: null },
      { tableName: 'tasks', columnName: 'title', dataType: 'text', udtName: 'text', isNullable: false, columnDefault: null },
      { tableName: 'tasks', columnName: 'description', dataType: 'text', udtName: 'text', isNullable: true, columnDefault: null },
      { tableName: 'tasks', columnName: 'tags', dataType: 'text', udtName: 'text', isNullable: false, columnDefault: null }, // type mismatch vs jsonb
      { tableName: 'tasks', columnName: 'status', dataType: 'text', udtName: 'text', isNullable: false, columnDefault: null },
      { tableName: 'tasks', columnName: 'priority', dataType: 'text', udtName: 'text', isNullable: false, columnDefault: null },
      { tableName: 'tasks', columnName: 'created_at', dataType: 'timestamp with time zone', udtName: 'timestamptz', isNullable: false, columnDefault: null },
      { tableName: 'tasks', columnName: 'updated_at', dataType: 'timestamp with time zone', udtName: 'timestamptz', isNullable: false, columnDefault: null },
      { tableName: 'task_updates', columnName: 'id', dataType: 'text', udtName: 'text', isNullable: false, columnDefault: null },
      { tableName: 'task_updates', columnName: 'task_id', dataType: 'text', udtName: 'text', isNullable: false, columnDefault: null },
      { tableName: 'task_updates', columnName: 'status', dataType: 'text', udtName: 'text', isNullable: true, columnDefault: null },
      { tableName: 'task_updates', columnName: 'message', dataType: 'text', udtName: 'text', isNullable: false, columnDefault: null },
      { tableName: 'task_updates', columnName: 'created_at', dataType: 'timestamp with time zone', udtName: 'timestamptz', isNullable: false, columnDefault: null },
    ],
    ['tasks_status_idx', 'tasks_updated_idx', 'task_updates_task_idx'],
  )

  assert.equal(plan.dangerousChanges.length, 1)
  assert.equal(plan.dangerousChanges[0].reason, 'ALTER_COLUMN_TYPE')
  assert.equal(plan.dangerousChanges[0].columnName, 'tags')
})
