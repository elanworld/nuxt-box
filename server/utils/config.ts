export const DEFAULT_APP_BASE_URL = '/apps/nuxt-box/'
export const DEFAULT_APP_ENTRY_URL = 'https://www.xianneng.top/apps/nuxt-box/'
export const DEFAULT_GATEWAY_JWT_ISSUER = 'https://www.xianneng.top'
export const DEFAULT_GATEWAY_JWT_AUDIENCE = 'nuxt-box'
export const DEFAULT_GATEWAY_JWT_ALGORITHMS = ['EdDSA']

export function normalizeBaseUrl(raw?: string | null): string {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) {
    return DEFAULT_APP_BASE_URL
  }
  if (trimmed === '/') {
    return '/'
  }
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  const collapsed = withLeading.replace(/\/+/g, '/')
  const normalized = collapsed.endsWith('/') ? collapsed : `${collapsed}/`
  if (normalized === '/task-library/') {
    return DEFAULT_APP_BASE_URL
  }
  return normalized
}

export function isProductionRuntime(): boolean {
  return process.env.NODE_ENV === 'production'
}

export function parseOptionalBoolean(raw?: string | null): boolean | undefined {
  if (raw == null) return undefined
  const normalized = raw.trim().toLowerCase()
  if (normalized === 'true' || normalized === '1' || normalized === 'yes' || normalized === 'on') {
    return true
  }
  if (normalized === 'false' || normalized === '0' || normalized === 'no' || normalized === 'off') {
    return false
  }
  return undefined
}

export function getAppBaseUrl(): string {
  if (process.env.NUXT_APP_BASE_URL) {
    return normalizeBaseUrl(process.env.NUXT_APP_BASE_URL)
  }
  try {
    const config = useRuntimeConfig()
    if (config?.app?.baseURL) {
      return normalizeBaseUrl(config.app.baseURL)
    }
  } catch {
    // Outside Nitro runtime context
  }
  return DEFAULT_APP_BASE_URL
}

export interface CloudSqlConnectionConfig {
  host: string
  user: string
  password: string
  database: string
}

export type DatabaseTarget = 'cloudsql' | 'database-url' | 'dev-pglite' | 'missing-production-config'

export function getCloudSqlConfig(
  env?: Record<string, string | undefined>,
): CloudSqlConnectionConfig | undefined {
  const source = env ?? process.env
  const host = source.SQL_HOST?.trim()
  const user = source.SQL_USER?.trim()
  const password = source.SQL_PASSWORD
  const database = source.SQL_DB_NAME?.trim()
  if (!host || !user || !password || !database) {
    return undefined
  }
  return { host, user, password, database }
}

export function getDatabaseUrl(env?: Record<string, string | undefined>): string | undefined {
  const source = env ?? process.env
  const fromEnv = source.DATABASE_URL?.trim()
  if (fromEnv) {
    return fromEnv
  }
  if (!env) {
    try {
      const config = useRuntimeConfig()
      const fromConfig = typeof config?.databaseUrl === 'string' ? config.databaseUrl.trim() : ''
      return fromConfig || undefined
    } catch {
      return undefined
    }
  }
  return undefined
}

export function getDatabaseSslConfig(
  databaseUrl?: string,
): { rejectUnauthorized: boolean } | undefined {
  if (databaseUrl && /[?&]sslmode=(require|verify-ca|verify-full)\b/i.test(databaseUrl)) {
    return { rejectUnauthorized: true }
  }
  return undefined
}

export function getDevTestDatabaseDir(): string {
  return '.data/dev-pglite'
}

export function resolveDatabaseTarget(env?: Record<string, string | undefined>): DatabaseTarget {
  const source = env ?? process.env
  const nodeEnv = source.NODE_ENV?.trim()
  const isProd = nodeEnv === 'production'

  if (!isProd && parseOptionalBoolean(source.DEV_FORCE_PGLITE) === true) {
    return 'dev-pglite'
  }

  const cloudSql = getCloudSqlConfig(source)
  const useIsolatedDevDb = shouldUseIsolatedDevDatabase(source)
  const rawDatabaseUrl = getDatabaseUrl(env)
  const usableDatabaseUrl = useIsolatedDevDb ? undefined : rawDatabaseUrl
  const preferDatabaseUrl = parseOptionalBoolean(source.DB_PREFER_DATABASE_URL) === true

  if (preferDatabaseUrl && usableDatabaseUrl) {
    return 'database-url'
  }

  if (cloudSql) {
    return 'cloudsql'
  }

  if (usableDatabaseUrl) {
    return 'database-url'
  }

  if (isProd) {
    return 'missing-production-config'
  }

  return 'dev-pglite'
}

export function validateEntryUrl(raw?: string | null): string | undefined {
  const trimmed = (raw ?? '').trim()
  if (!trimmed) {
    return undefined
  }
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) {
      return undefined
    }
    return trimmed
  }
  try {
    const parsed = new URL(trimmed)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString()
    }
    return undefined
  } catch {
    return undefined
  }
}

export function getAppEntryUrl(): string | undefined {
  const fromEnv = validateEntryUrl(process.env.APP_ENTRY_URL)
  if (fromEnv) {
    return fromEnv
  }
  try {
    const config = useRuntimeConfig()
    const fromConfig = validateEntryUrl(typeof config?.appEntryUrl === 'string' ? config.appEntryUrl : undefined)
    if (fromConfig) {
      return fromConfig
    }
  } catch {
    // Outside Nitro runtime context
  }
  return DEFAULT_APP_ENTRY_URL
}

export interface GatewayAuthRuntimeSettings {
  jwtPublicKey?: string
  jwtIssuer?: string
  jwtAudience?: string
  jwtAlgorithms: string[]
  clockToleranceSec: number
  devPreviewAuthEnabled: boolean
}

const ALLOWED_JWT_ALGS = new Set([
  'EdDSA',
  'RS256',
  'RS384',
  'RS512',
  'ES256',
  'ES384',
  'ES512',
])

export function parseAllowedAlgorithms(raw?: string): string[] {
  if (!raw || !raw.trim()) {
    return [...DEFAULT_GATEWAY_JWT_ALGORITHMS]
  }
  const parsed = raw
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0 && ALLOWED_JWT_ALGS.has(item))
  return parsed.length > 0 ? parsed : [...DEFAULT_GATEWAY_JWT_ALGORITHMS]
}

export function isPemPublicKey(raw: string): boolean {
  return /-----BEGIN\s+PUBLIC\s+KEY-----/i.test(raw)
}

export function normalizePemPublicKey(raw: string): string {
  const unescaped = raw
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r\n/g, '\n')
  const match = unescaped.match(/-----BEGIN\s+PUBLIC\s+KEY-----([\s\S]*?)-----END\s+PUBLIC\s+KEY-----/i)
  const base64Body = (match ? match[1] : unescaped).replace(/\s+/g, '')
  const wrappedLines = base64Body.match(/.{1,64}/g) ?? [base64Body]
  return `-----BEGIN PUBLIC KEY-----\n${wrappedLines.join('\n')}\n-----END PUBLIC KEY-----`
}

function isPlaceholderEnvValue(key: string, value?: string): boolean {
  if (!value) return true
  const trimmed = value.trim()
  return !trimmed || trimmed === key
}

export function getGatewayAuthSettings(
  env?: Record<string, string | undefined>,
): GatewayAuthRuntimeSettings {
  const source = env ?? process.env
  const nodeEnv = source.NODE_ENV?.trim()
  const isProd = nodeEnv === 'production'

  let runtimePublicKey: string | undefined
  let runtimeAlgorithms: string | undefined
  let runtimeIssuer: string | undefined
  let runtimeAudience: string | undefined
  if (!env) {
    try {
      const config = useRuntimeConfig()
      if (typeof config?.gatewayJwtPublicKey === 'string') runtimePublicKey = config.gatewayJwtPublicKey
      if (typeof config?.gatewayJwtAlgorithms === 'string') runtimeAlgorithms = config.gatewayJwtAlgorithms
      if (typeof config?.gatewayJwtIssuer === 'string') runtimeIssuer = config.gatewayJwtIssuer
      if (typeof config?.gatewayJwtAudience === 'string') runtimeAudience = config.gatewayJwtAudience
    } catch {
      // Outside Nitro runtime context
    }
  }

  const candidatePublicKey = env ? env.GATEWAY_JWT_PUBLIC_KEY : (process.env.GATEWAY_JWT_PUBLIC_KEY || runtimePublicKey)
  const rawPublicKey = isPlaceholderEnvValue('GATEWAY_JWT_PUBLIC_KEY', candidatePublicKey)
    ? undefined
    : candidatePublicKey!.trim()

  const jwtPublicKey = rawPublicKey ? normalizePemPublicKey(rawPublicKey) : undefined
  const jwtIssuer = (env ? env.GATEWAY_JWT_ISSUER : (process.env.GATEWAY_JWT_ISSUER || runtimeIssuer))?.trim() || DEFAULT_GATEWAY_JWT_ISSUER
  const jwtAudience = (env ? env.GATEWAY_JWT_AUDIENCE : (process.env.GATEWAY_JWT_AUDIENCE || runtimeAudience))?.trim() || DEFAULT_GATEWAY_JWT_AUDIENCE
  const jwtAlgorithms = parseAllowedAlgorithms(
    env ? env.GATEWAY_JWT_ALGORITHMS : (process.env.GATEWAY_JWT_ALGORITHMS || runtimeAlgorithms),
  )

  const explicitDevPreview = parseOptionalBoolean(source.DEV_PREVIEW_AUTH)
  // Production MUST NEVER bypass gateway authentication under any circumstance.
  // In local/AI Studio development (NODE_ENV=development), enable dev preview auth by default
  // unless explicitly disabled via DEV_PREVIEW_AUTH=false. In NODE_ENV=test, keep strict auth
  // whenever GATEWAY_JWT_PUBLIC_KEY is configured.
  const devPreviewAuthEnabled = isProd
    ? false
    : explicitDevPreview !== undefined
      ? explicitDevPreview
      : nodeEnv === 'development' || !jwtPublicKey

  return {
    jwtPublicKey,
    jwtIssuer,
    jwtAudience,
    jwtAlgorithms,
    clockToleranceSec: 30,
    devPreviewAuthEnabled,
  }
}

export function shouldUseIsolatedDevDatabase(
  env?: Record<string, string | undefined>,
): boolean {
  const source = env ?? process.env
  const nodeEnv = source.NODE_ENV?.trim()
  if (nodeEnv === 'production') {
    return false
  }
  const explicitRemoteDb = parseOptionalBoolean(source.DEV_USE_REMOTE_DB)
  if (explicitRemoteDb === true) {
    return false
  }
  const settings = getGatewayAuthSettings(env)
  return nodeEnv === 'development' && settings.devPreviewAuthEnabled
}