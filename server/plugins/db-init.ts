import { closePostgresHandle, getPostgresHandle } from '../utils/db'

export default defineNitroPlugin((nitroApp) => {
  // Run safe additive schema migrations on server startup (deploy-time auto-migration)
  void getPostgresHandle().catch((err) => {
    console.error('[db] Initial database connection / auto-migration failed:', err instanceof Error ? err.message : err)
  })

  nitroApp.hooks.hook('close', async () => {
    await closePostgresHandle()
  })
})
