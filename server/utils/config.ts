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

export function getDatabaseUrl(): string | undefined {
  const fromEnv = process.env.DATABASE_URL?.trim()
  if (fromEnv) {
    return fromEnv
  }
  try {
    const config = useRuntimeConfig()
    const fromConfig = typeof config?.databaseUrl === 'string' ? config.databaseUrl.trim() : ''
    return fromConfig || undefined
  } catch {
    return undefined
  }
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
  const isProd = (env ? env.NODE_ENV : process.env.NODE_ENV) === 'production'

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

  // Production MUST NEVER bypass gateway authentication under any circumstance.
  const devPreviewAuthEnabled = !isProd && !jwtPublicKey

  return {
    jwtPublicKey,
    jwtIssuer,
    jwtAudience,
    jwtAlgorithms,
    clockToleranceSec: 30,
    devPreviewAuthEnabled,
  }
}