import { closePostgresHandle, getPostgresHandle } from '../utils/db'
import { resolveDatabaseTarget } from '../utils/config'

export default defineNitroPlugin((nitroApp) => {
  // Keep Cloud SQL strictly lazy on incoming requests (scale-to-zero friendly,
  // and avoids startup DDL with data-only runtime SQL_USER).
  if (resolveDatabaseTarget() !== 'cloudsql') {
    void getPostgresHandle().catch((err) => {
      console.error('[db] Initial database connection / auto-migration failed:', err instanceof Error ? err.message : err)
    })
  }

  nitroApp.hooks.hook('close', async () => {
    await closePostgresHandle()
  })
})
