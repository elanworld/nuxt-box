export type StatementSafety = 'safe' | 'dangerous'

export type DangerReason =
  | 'DROP_TABLE'
  | 'DROP_COLUMN'
  | 'DROP_CONSTRAINT'
  | 'DROP_OBJECT'
  | 'TRUNCATE_TABLE'
  | 'ALTER_COLUMN_TYPE'
  | 'RENAME_OBJECT'
  | 'ADD_NOT_NULL_COLUMN_WITHOUT_DEFAULT'
  | 'UNCLASSIFIED_DDL'

export interface ClassifiedStatement {
  sql: string
  safety: StatementSafety
  category: string
  reason?: DangerReason
  detail?: string
}

export interface LiveColumnInfo {
  tableName: string
  columnName: string
  dataType: string
  udtName: string
  isNullable: boolean
  columnDefault: string | null
}

export interface ExpectedColumnSpec {
  name: string
  sqlType: string
  notNull: boolean
  defaultSql?: string
  primaryKey?: boolean
}

export interface ExpectedForeignKeySpec {
  columns: string[]
  foreignTable: string
  foreignColumns: string[]
  onDelete?: string
  onUpdate?: string
}

export interface ExpectedIndexSpec {
  name: string
  columns: string[]
  unique: boolean
}

export interface ExpectedTableSpec {
  name: string
  columns: ExpectedColumnSpec[]
  foreignKeys: ExpectedForeignKeySpec[]
  indexes: ExpectedIndexSpec[]
}

export interface DangerousSchemaDrift {
  reason: DangerReason
  tableName: string
  columnName?: string
  detail: string
  suggestedManualSql?: string
}

export interface SchemaDiffPlan {
  safeStatements: ClassifiedStatement[]
  dangerousChanges: DangerousSchemaDrift[]
}

const INTERNAL_TABLES = new Set(['_app_schema_migrations', '__drizzle_migrations'])

export function splitSqlStatements(sqlText: string): string[] {
  const statements: string[] = []
  let current = ''
  let inSingle = false
  let inDouble = false
  let inLineComment = false
  let inBlockComment = false
  let dollarTag: string | null = null

  const normalized = sqlText.replace(/-->\s*statement-breakpoint/gi, ';')

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i]
    const next = normalized[i + 1]

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false
        current += ch
      }
      continue
    }

    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false
        i++
      }
      continue
    }

    if (dollarTag) {
      if (normalized.startsWith(dollarTag, i)) {
        current += dollarTag
        i += dollarTag.length - 1
        dollarTag = null
      } else {
        current += ch
      }
      continue
    }

    if (!inSingle && !inDouble) {
      if (ch === '-' && next === '-') {
        inLineComment = true
        i++
        continue
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true
        i++
        continue
      }
      if (ch === '$') {
        const match = normalized.slice(i).match(/^\$[A-Za-z_0-9]*\$/)
        if (match) {
          dollarTag = match[0]
          current += dollarTag
          i += dollarTag.length - 1
          continue
        }
      }
    }

    if (ch === "'" && !inDouble) {
      if (inSingle && next === "'") {
        current += "''"
        i++
        continue
      }
      inSingle = !inSingle
      current += ch
      continue
    }

    if (ch === '"' && !inSingle) {
      if (inDouble && next === '"') {
        current += '""'
        i++
        continue
      }
      inDouble = !inDouble
      current += ch
      continue
    }

    if (ch === ';' && !inSingle && !inDouble) {
      const trimmed = current.trim()
      if (trimmed) {
        statements.push(trimmed)
      }
      current = ''
      continue
    }

    current += ch
  }

  const tail = current.trim()
  if (tail) {
    statements.push(tail)
  }

  return statements
}

export function classifySqlStatement(rawSql: string): ClassifiedStatement {
  const sql = rawSql.trim().replace(/;+\s*$/, '')
  const collapsed = sql.replace(/\s+/g, ' ').trim()
  const upper = collapsed.toUpperCase()

  if (/^DROP\s+TABLE\b/.test(upper)) {
    return { sql, safety: 'dangerous', category: 'DROP_TABLE', reason: 'DROP_TABLE', detail: 'Dropping a table requires explicit confirmation.' }
  }

  if (/^TRUNCATE\b/.test(upper)) {
    return { sql, safety: 'dangerous', category: 'TRUNCATE_TABLE', reason: 'TRUNCATE_TABLE', detail: 'Truncating a table requires explicit confirmation.' }
  }

  if (/^DROP\s+(INDEX|SCHEMA|VIEW|TYPE|SEQUENCE|TRIGGER|FUNCTION)\b/.test(upper)) {
    return { sql, safety: 'dangerous', category: 'DROP_OBJECT', reason: 'DROP_OBJECT', detail: 'Dropping database objects requires explicit confirmation.' }
  }

  if (/^CREATE\s+SCHEMA\b/.test(upper)) {
    return { sql, safety: 'safe', category: 'CREATE_SCHEMA' }
  }

  if (/^CREATE\s+TABLE\b/.test(upper)) {
    return { sql, safety: 'safe', category: 'CREATE_TABLE' }
  }

  if (/^CREATE\s+(UNIQUE\s+)?INDEX\b/.test(upper)) {
    return { sql, safety: 'safe', category: 'CREATE_INDEX' }
  }

  if (/^COMMENT\s+ON\b/.test(upper)) {
    return { sql, safety: 'safe', category: 'COMMENT' }
  }

  if (/^ALTER\s+TABLE\b/.test(upper)) {
    if (/\bDROP\s+COLUMN\b/.test(upper) || /\bDROP\s+(?:IF\s+EXISTS\s+)?(?!"?CONSTRAINT\b)/i.test(upper.replace(/^ALTER\s+TABLE\s+\S+\s+/i, ''))) {
      // Distinguish DROP CONSTRAINT vs DROP [COLUMN]
      if (/\bDROP\s+CONSTRAINT\b/.test(upper)) {
        return { sql, safety: 'dangerous', category: 'DROP_CONSTRAINT', reason: 'DROP_CONSTRAINT', detail: 'Dropping constraints requires explicit confirmation.' }
      }
      return { sql, safety: 'dangerous', category: 'DROP_COLUMN', reason: 'DROP_COLUMN', detail: 'Dropping a column requires explicit confirmation.' }
    }

    if (/\bDROP\s+CONSTRAINT\b/.test(upper)) {
      return { sql, safety: 'dangerous', category: 'DROP_CONSTRAINT', reason: 'DROP_CONSTRAINT', detail: 'Dropping constraints requires explicit confirmation.' }
    }

    if (/\bALTER\s+(?:COLUMN\s+)?\S+\s+(?:SET\s+DATA\s+)?TYPE\b/.test(upper)) {
      return { sql, safety: 'dangerous', category: 'ALTER_COLUMN_TYPE', reason: 'ALTER_COLUMN_TYPE', detail: 'Changing a column data type requires explicit confirmation.' }
    }

    if (/\bRENAME\s+(TO|COLUMN|CONSTRAINT)\b/.test(upper)) {
      return { sql, safety: 'dangerous', category: 'RENAME_OBJECT', reason: 'RENAME_OBJECT', detail: 'Renaming tables or columns requires explicit confirmation.' }
    }

    if (/\bADD\s+(?:COLUMN\s+)?/.test(upper) && !/\bADD\s+CONSTRAINT\b/.test(upper)) {
      const hasNotNull = /\bNOT\s+NULL\b/.test(upper)
      const hasDefault = /\bDEFAULT\b/.test(upper)
      if (hasNotNull && !hasDefault) {
        return {
          sql,
          safety: 'dangerous',
          category: 'ADD_COLUMN',
          reason: 'ADD_NOT_NULL_COLUMN_WITHOUT_DEFAULT',
          detail: 'Adding a NOT NULL column without a DEFAULT value can fail on existing rows and requires explicit confirmation.',
        }
      }
      return { sql, safety: 'safe', category: 'ADD_COLUMN' }
    }

    if (/\bADD\s+CONSTRAINT\b.*\bFOREIGN\s+KEY\b/.test(upper)) {
      return { sql, safety: 'safe', category: 'ADD_FOREIGN_KEY' }
    }

    return {
      sql,
      safety: 'dangerous',
      category: 'ALTER_TABLE_OTHER',
      reason: 'UNCLASSIFIED_DDL',
      detail: 'Non-additive ALTER TABLE operation requires explicit confirmation.',
    }
  }

  return {
    sql,
    safety: 'dangerous',
    category: 'UNCLASSIFIED_DDL',
    reason: 'UNCLASSIFIED_DDL',
    detail: 'Unrecognized DDL statement requires explicit confirmation.',
  }
}

export function normalizePgType(rawType: string): string {
  const cleaned = rawType.trim().toLowerCase().replace(/\s+/g, ' ')
  const aliasMap: Record<string, string> = {
    'timestamp with time zone': 'timestamptz',
    'timestamp without time zone': 'timestamp',
    'character varying': 'varchar',
    int4: 'integer',
    int: 'integer',
    int8: 'bigint',
    int2: 'smallint',
    bool: 'boolean',
    float8: 'double precision',
    float4: 'real',
    _text: 'text[]',
  }
  return aliasMap[cleaned] || cleaned
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`
}

function buildColumnDefinitionSql(col: ExpectedColumnSpec): string {
  const parts = [quoteIdent(col.name), col.sqlType]
  if (col.primaryKey) {
    parts.push('PRIMARY KEY')
  }
  if (col.notNull) {
    parts.push('NOT NULL')
  }
  if (col.defaultSql !== undefined) {
    parts.push(`DEFAULT ${col.defaultSql}`)
  }
  return parts.join(' ')
}

export function buildCreateTableSql(table: ExpectedTableSpec): string {
  const definitions = table.columns.map((col) => `  ${buildColumnDefinitionSql(col)}`)
  for (const fk of table.foreignKeys) {
    const localCols = fk.columns.map(quoteIdent).join(', ')
    const foreignCols = fk.foreignColumns.map(quoteIdent).join(', ')
    let clause = `  FOREIGN KEY (${localCols}) REFERENCES ${quoteIdent(fk.foreignTable)} (${foreignCols})`
    if (fk.onDelete) {
      clause += ` ON DELETE ${fk.onDelete.toUpperCase()}`
    }
    if (fk.onUpdate) {
      clause += ` ON UPDATE ${fk.onUpdate.toUpperCase()}`
    }
    definitions.push(clause)
  }
  return `CREATE TABLE IF NOT EXISTS ${quoteIdent(table.name)} (\n${definitions.join(',\n')}\n)`
}

export function buildAddColumnSql(tableName: string, col: ExpectedColumnSpec): string {
  return `ALTER TABLE ${quoteIdent(tableName)} ADD COLUMN IF NOT EXISTS ${buildColumnDefinitionSql(col)}`
}

export function buildCreateIndexSql(tableName: string, idx: ExpectedIndexSpec): string {
  const uniqueSql = idx.unique ? 'UNIQUE ' : ''
  const colsSql = idx.columns.map(quoteIdent).join(', ')
  return `CREATE ${uniqueSql}INDEX IF NOT EXISTS ${quoteIdent(idx.name)} ON ${quoteIdent(tableName)} (${colsSql})`
}

export function diffLiveSchemaAgainstExpected(
  expectedTables: ExpectedTableSpec[],
  liveTableNames: string[],
  liveColumns: LiveColumnInfo[],
  liveIndexNames: string[],
): SchemaDiffPlan {
  const safeStatements: ClassifiedStatement[] = []
  const dangerousChanges: DangerousSchemaDrift[] = []

  const liveTableSet = new Set(liveTableNames)
  const expectedTableMap = new Map(expectedTables.map((t) => [t.name, t]))
  const liveIndexSet = new Set(liveIndexNames)

  const liveColumnsByTable = new Map<string, Map<string, LiveColumnInfo>>()
  for (const col of liveColumns) {
    if (!liveColumnsByTable.has(col.tableName)) {
      liveColumnsByTable.set(col.tableName, new Map())
    }
    liveColumnsByTable.get(col.tableName)!.set(col.columnName, col)
  }

  // 1. Detect tables present in live DB that were removed from schema.ts (DROP TABLE candidate - never auto-run)
  for (const liveTable of liveTableNames) {
    if (INTERNAL_TABLES.has(liveTable)) {
      continue
    }
    if (!expectedTableMap.has(liveTable)) {
      dangerousChanges.push({
        reason: 'DROP_TABLE',
        tableName: liveTable,
        detail: `Table "${liveTable}" exists in PostgreSQL but is not defined in schema.ts. Dropping tables is never auto-executed.`,
        suggestedManualSql: `DROP TABLE ${quoteIdent(liveTable)};`,
      })
    }
  }

  // 2. Check expected tables, columns, and indexes
  for (const table of expectedTables) {
    if (!liveTableSet.has(table.name)) {
      safeStatements.push(classifySqlStatement(buildCreateTableSql(table)))
      for (const idx of table.indexes) {
        if (!liveIndexSet.has(idx.name)) {
          safeStatements.push(classifySqlStatement(buildCreateIndexSql(table.name, idx)))
        }
      }
      continue
    }

    const existingCols = liveColumnsByTable.get(table.name) ?? new Map<string, LiveColumnInfo>()
    const expectedColSet = new Set(table.columns.map((c) => c.name))

    // Detect removed columns (DROP COLUMN candidate - never auto-run)
    for (const [colName] of existingCols) {
      if (!expectedColSet.has(colName)) {
        dangerousChanges.push({
          reason: 'DROP_COLUMN',
          tableName: table.name,
          columnName: colName,
          detail: `Column "${table.name}"."${colName}" exists in PostgreSQL but is not defined in schema.ts. Dropping columns is never auto-executed.`,
          suggestedManualSql: `ALTER TABLE ${quoteIdent(table.name)} DROP COLUMN ${quoteIdent(colName)};`,
        })
      }
    }

    // Check missing columns or type mismatches
    for (const col of table.columns) {
      const liveCol = existingCols.get(col.name)
      if (!liveCol) {
        const addSql = buildAddColumnSql(table.name, col)
        const classified = classifySqlStatement(addSql)
        if (classified.safety === 'safe') {
          safeStatements.push(classified)
        } else {
          dangerousChanges.push({
            reason: classified.reason || 'ADD_NOT_NULL_COLUMN_WITHOUT_DEFAULT',
            tableName: table.name,
            columnName: col.name,
            detail: classified.detail || `Adding column "${table.name}"."${col.name}" requires confirmation.`,
            suggestedManualSql: `${addSql};`,
          })
        }
        continue
      }

      const expectedType = normalizePgType(col.sqlType)
      const actualType = normalizePgType(liveCol.dataType === 'USER-DEFINED' ? liveCol.udtName : liveCol.dataType)
      if (expectedType !== actualType) {
        dangerousChanges.push({
          reason: 'ALTER_COLUMN_TYPE',
          tableName: table.name,
          columnName: col.name,
          detail: `Column "${table.name}"."${col.name}" has live type "${actualType}" but schema expects "${expectedType}". Type changes require explicit confirmation.`,
          suggestedManualSql: `ALTER TABLE ${quoteIdent(table.name)} ALTER COLUMN ${quoteIdent(col.name)} TYPE ${col.sqlType};`,
        })
      }
    }

    // Safe additive indexes
    for (const idx of table.indexes) {
      if (!liveIndexSet.has(idx.name)) {
        safeStatements.push(classifySqlStatement(buildCreateIndexSql(table.name, idx)))
      }
    }
  }

  return { safeStatements, dangerousChanges }
}
