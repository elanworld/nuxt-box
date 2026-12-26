import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { Pool } from 'pg'
import * as schema from './schema.ts'

export interface CloudSqlPoolConfig {
  host: string
  user: string
  password: string
  database: string
}

declare global {
  var _postgresPool: Pool | undefined
}

export function createCloudSqlPool(config?: CloudSqlPoolConfig): Pool {
  const host = config?.host ?? process.env['SQL_HOST']
  const user = config?.user ?? process.env['SQL_USER']
  const password = config?.password ?? process.env['SQL_PASSWORD']
  const database = config?.database ?? process.env['SQL_DB_NAME']

  const pool = new Pool({
    host,
    user,
    password,
    database,
    ssl: false,
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  })

  pool.on('error', (err) => {
    console.error('[db] Unexpected error on idle Cloud SQL pool client:', err instanceof Error ? err.message : err)
  })

  return pool
}

export function createPool(): Pool {
  if (!global._postgresPool) {
    global._postgresPool = createCloudSqlPool()
  }
  return global._postgresPool
}

export function getCloudSqlDb(): NodePgDatabase<typeof schema> {
  return drizzle(createPool(), { schema })
}
