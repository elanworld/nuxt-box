import { getAppBaseUrl } from '../utils/config'
import { getPostgresHandle } from '../utils/db'
import { classifyDatabaseError } from '../database/drivers/db-postgres'

export default defineEventHandler(async (event) => {
  try {
    const handle = await getPostgresHandle()
    await handle.executor.query('SELECT 1 AS ok')
    return {
      ok: true,
      service: 'nuxt-box',
      baseURL: getAppBaseUrl(),
      database: 'ok',
    }
  } catch (err) {
    const classified = classifyDatabaseError(err)
    console.error(`[health] Database check failed (${classified.category}/${classified.code}): ${classified.reason}`)
    setResponseStatus(event, 503)
    return {
      ok: false,
      service: 'nuxt-box',
      baseURL: getAppBaseUrl(),
      database: 'error',
      errorCategory: classified.category,
      errorCode: classified.code,
    }
  }
})
