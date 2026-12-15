import type { H3Event } from 'h3'
import { usePostgresDb, getPostgresHandle, closePostgresHandle, type AppPostgresDb } from '../database/drivers/db-postgres'

export type AppDb = AppPostgresDb

export async function useAppDb(_event?: H3Event): Promise<AppDb> {
  return usePostgresDb()
}

export { getPostgresHandle, closePostgresHandle }
