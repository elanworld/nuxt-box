import { randomBytes } from 'node:crypto'
import { importSPKI, jwtVerify, SignJWT, type JWTPayload, type KeyLike } from 'jose'
import {
  getGatewayAuthSettings,
  isProductionRuntime,
  type GatewayAuthRuntimeSettings,
} from './config'
import {
  DEFAULT_UNDECLARED_API_SCOPES,
  isApiRequestPath,
  isStaticAssetPath,
  matchApiPermission,
  PAGE_ACCESS_ALLOWED_SCOPES,
  stripBaseUrl,
  type ApiPermissionEntry,
} from './api-permissions'

export const GATEWAY_AUTH_HEADER = 'x-gateway-authorization'

export interface GatewayAuthContext {
  sub?: string
  iss: string
  aud: string | string[]
  scopes: string[]
  exp: number
  iat?: number
  jti?: string
  isDevPreviewToken: boolean
  claims: JWTPayload
}

export type AuthDecision =
  | {
      action: 'allow'
      auth?: GatewayAuthContext
      permission?: ApiPermissionEntry | null
    }
  | {
      action: 'redirect'
      statusCode: 302
      location: string
      reason: string
    }
  | {
      action: 'reject'
      statusCode: 401 | 403 | 503
      code: string
      message: string
    }

const publicKeyCache = new Map<string, Promise<KeyLike>>()
let devPreviewKeyMaterial: Uint8Array | null = null

function getDevPreviewSecretBytes(): Uint8Array {
  if (isProductionRuntime()) {
    throw new Error('Development preview JWT signing is strictly forbidden in production')
  }
  if (!devPreviewKeyMaterial) {
    devPreviewKeyMaterial = randomBytes(32)
  }
  return devPreviewKeyMaterial
}

export function extractGatewayToken(headerValue?: string | string[] | null): string | null {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue
  if (!raw || typeof raw !== 'string') {
    return null
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return null
  }
  const bearerMatch = trimmed.match(/^Bearer\s+(.+)$/i)
  if (bearerMatch) {
    const token = bearerMatch[1].trim()
    return token.length > 0 ? token : null
  }
  // Allow compact JWS format directly if gateway omits "Bearer " prefix
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(trimmed)) {
    return trimmed
  }
  return null
}

export function parseScopesFromPayload(payload: JWTPayload): string[] {
  const collected = new Set<string>()
  const candidates = [payload.scope, payload.scopes, payload.scp]
  for (const candidate of candidates) {
    if (typeof candidate === 'string') {
      for (const token of candidate.split(/[\s,]+/)) {
        const clean = token.trim()
        if (clean) collected.add(clean)
      }
    } else if (Array.isArray(candidate)) {
      for (const item of candidate) {
        if (typeof item === 'string' && item.trim()) {
          collected.add(item.trim())
        }
      }
    }
  }
  return [...collected]
}

export function scopeSatisfies(grantedScope: string, requiredScope: string): boolean {
  if (grantedScope === '*' || grantedScope === 'nuxt-box:*') {
    return true
  }
  if (grantedScope === requiredScope) {
    return true
  }
  if (grantedScope.endsWith(':*')) {
    const prefix = grantedScope.slice(0, -1)
    return requiredScope.startsWith(prefix)
  }
  return false
}

export function hasRequiredScopes(
  grantedScopes: string[],
  requiredScopes: string[],
  mode: 'all' | 'any' = 'all',
): boolean {
  if (requiredScopes.length === 0) {
    return true
  }
  if (grantedScopes.length === 0) {
    return false
  }
  if (mode === 'any') {
    return requiredScopes.some((req) => grantedScopes.some((g) => scopeSatisfies(g, req)))
  }
  return requiredScopes.every((req) => grantedScopes.some((g) => scopeSatisfies(g, req)))
}

async function resolveVerificationKey(
  settings: GatewayAuthRuntimeSettings,
  algHint?: string,
): Promise<KeyLike> {
  if (settings.jwtPublicKey) {
    const cacheKey = `${algHint || settings.jwtAlgorithms[0]}::${settings.jwtPublicKey}`
    let cached = publicKeyCache.get(cacheKey)
    if (!cached) {
      cached = importSPKI(settings.jwtPublicKey, algHint || settings.jwtAlgorithms[0] || 'EdDSA')
      publicKeyCache.set(cacheKey, cached)
    }
    return cached
  }
  throw new Error('GATEWAY_JWT_PUBLIC_KEY is not configured')
}

export class GatewayAuthError extends Error {
  readonly code: string
  readonly statusCode: 401 | 503

  constructor(code: string, message: string, statusCode: 401 | 503 = 401) {
    super(message)
    this.name = 'GatewayAuthError'
    this.code = code
    this.statusCode = statusCode
  }
}

export async function verifyGatewayJwt(
  token: string,
  settings: GatewayAuthRuntimeSettings,
  options: { isDevPreviewToken?: boolean; overrideKey?: Uint8Array } = {},
): Promise<GatewayAuthContext> {
  if (!settings.jwtIssuer || !settings.jwtAudience) {
    throw new GatewayAuthError(
      'GATEWAY_AUTH_MISCONFIGURED',
      'Gateway JWT issuer or audience is not configured on the server',
      503,
    )
  }

  if (!options.overrideKey && !settings.jwtPublicKey) {
    throw new GatewayAuthError(
      'GATEWAY_AUTH_MISCONFIGURED',
      'GATEWAY_JWT_PUBLIC_KEY is not configured on the server',
      503,
    )
  }

  // Extract header algorithm safely before verification to pick correct SPKI algorithm
  let headerAlg: string | undefined
  try {
    const [rawHeader] = token.split('.')
    if (!rawHeader) {
      throw new Error('Invalid JWT structure')
    }
    const decoded = JSON.parse(Buffer.from(rawHeader, 'base64url').toString('utf8')) as { alg?: unknown }
    if (typeof decoded.alg !== 'string' || !settings.jwtAlgorithms.includes(decoded.alg)) {
      throw new GatewayAuthError('INVALID_TOKEN_ALG', 'JWT algorithm is not permitted', 401)
    }
    headerAlg = decoded.alg
  } catch (err) {
    if (err instanceof GatewayAuthError) throw err
    throw new GatewayAuthError('MALFORMED_TOKEN', 'Malformed gateway JWT header', 401)
  }

  let key: Uint8Array | KeyLike
  try {
    key = options.overrideKey ?? (await resolveVerificationKey(settings, headerAlg))
  } catch {
    console.error(`[auth] Failed to load gateway verification key for alg=${headerAlg}`)
    throw new GatewayAuthError(
      'GATEWAY_KEY_INVALID',
      'Gateway JWT verification key is invalid or misconfigured on the server',
      503,
    )
  }

  let payload: JWTPayload
  try {
    const verified = await jwtVerify(token, key, {
      issuer: settings.jwtIssuer,
      audience: settings.jwtAudience,
      algorithms: settings.jwtAlgorithms,
      clockTolerance: settings.clockToleranceSec,
      requiredClaims: ['exp', 'iss', 'aud'],
    })
    payload = verified.payload
  } catch {
    throw new GatewayAuthError('INVALID_GATEWAY_TOKEN', 'Gateway JWT verification failed', 401)
  }

  if (typeof payload.exp !== 'number') {
    throw new GatewayAuthError('MISSING_EXP_CLAIM', 'Gateway JWT must contain exp claim', 401)
  }

  const scopes = parseScopesFromPayload(payload)
  if (scopes.length === 0) {
    throw new GatewayAuthError('MISSING_SCOPE_CLAIM', 'Gateway JWT must contain authorization scope', 401)
  }

  return {
    sub: typeof payload.sub === 'string' ? payload.sub : undefined,
    iss: String(payload.iss),
    aud: payload.aud as string | string[],
    scopes,
    exp: payload.exp,
    iat: typeof payload.iat === 'number' ? payload.iat : undefined,
    jti: typeof payload.jti === 'string' ? payload.jti : undefined,
    isDevPreviewToken: Boolean(options.isDevPreviewToken),
    claims: payload,
  }
}

export async function mintDevPreviewToken(
  scopes: string[] = ['nuxt-box:access', 'tasks:read', 'tasks:write'],
): Promise<{ token: string; settings: GatewayAuthRuntimeSettings; key: Uint8Array }> {
  if (isProductionRuntime()) {
    throw new Error('Development preview JWT minting is strictly forbidden in production')
  }
  const key = getDevPreviewSecretBytes()
  const settings: GatewayAuthRuntimeSettings = {
    jwtIssuer: 'dev-preview-gateway',
    jwtAudience: 'nuxt-box',
    jwtAlgorithms: ['HS256'],
    clockToleranceSec: 30,
    devPreviewAuthEnabled: true,
  }
  const token = await new SignJWT({
    scope: scopes.join(' '),
    env: 'development-preview',
  })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(settings.jwtIssuer!)
    .setAudience(settings.jwtAudience!)
    .setSubject('dev-preview-user')
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(key)

  return { token, settings, key }
}

export async function evaluateGatewayRequest(input: {
  method: string
  pathname: string
  baseUrl: string
  headerValue?: string | string[] | null
  appEntryUrl?: string
  env?: Record<string, string | undefined>
}): Promise<AuthDecision> {
  const appRelativePath = stripBaseUrl(input.pathname, input.baseUrl)
  const isApi = isApiRequestPath(appRelativePath)

  // Allow static assets (JS/CSS chunks, favicon, robots)
  if (!isApi && isStaticAssetPath(appRelativePath)) {
    return { action: 'allow', permission: null }
  }

  // Check API permission manifest for explicitly public routes (e.g. /api/health)
  const matchedPermission = isApi ? matchApiPermission(input.method, appRelativePath) : null
  if (isApi && matchedPermission?.permission === 'public') {
    return { action: 'allow', permission: matchedPermission }
  }

  const settings = getGatewayAuthSettings(input.env)
  const rawToken = extractGatewayToken(input.headerValue)

  let authContext: GatewayAuthContext | null = null
  let authFailure: { statusCode: 401 | 503; code: string; message: string } | null = null

  if (rawToken) {
    try {
      authContext = await verifyGatewayJwt(rawToken, settings)
    } catch (err) {
      if (err instanceof GatewayAuthError) {
        authFailure = { statusCode: err.statusCode, code: err.code, message: err.message }
      } else {
        authFailure = {
          statusCode: 401,
          code: 'INVALID_GATEWAY_TOKEN',
          message: 'Gateway JWT verification failed',
        }
      }
    }
  } else if (settings.devPreviewAuthEnabled && (input.env?.NODE_ENV ?? process.env.NODE_ENV) !== 'production') {
    // Development preview ONLY: mint and verify an ephemeral dev JWT through the real jose verifier
    const devBundle = await mintDevPreviewToken()
    authContext = await verifyGatewayJwt(devBundle.token, devBundle.settings, {
      isDevPreviewToken: true,
      overrideKey: devBundle.key,
    })
  } else {
    authFailure = {
      statusCode: 401,
      code: 'MISSING_GATEWAY_TOKEN',
      message: 'Missing X-Gateway-Authorization JWT header',
    }
  }

  // Handle missing or invalid gateway JWT
  if (!authContext || authFailure) {
    if (isApi) {
      return {
        action: 'reject',
        statusCode: authFailure?.statusCode ?? 401,
        code: authFailure?.code ?? 'UNAUTHORIZED',
        message: authFailure?.message ?? 'Unauthorized gateway request',
      }
    }
    // Page request without valid gateway authorization -> HTTP 302 redirect to APP_ENTRY_URL
    if (input.appEntryUrl) {
      return {
        action: 'redirect',
        statusCode: 302,
        location: input.appEntryUrl,
        reason: authFailure?.code ?? 'UNAUTHORIZED',
      }
    }
    return {
      action: 'reject',
      statusCode: 401,
      code: authFailure?.code ?? 'UNAUTHORIZED',
      message: 'Unauthorized request (APP_ENTRY_URL is not configured for redirect)',
    }
  }

  // Enforce authorization scopes
  if (isApi) {
    // Undeclared API endpoints are protected by default
    const requiredScopes = matchedPermission
      ? matchedPermission.requiredScopes
      : DEFAULT_UNDECLARED_API_SCOPES

    if (!hasRequiredScopes(authContext.scopes, requiredScopes, 'all')) {
      return {
        action: 'reject',
        statusCode: 403,
        code: 'INSUFFICIENT_SCOPE',
        message: `Insufficient gateway token scope; required: ${requiredScopes.join(', ')}`,
      }
    }

    return {
      action: 'allow',
      auth: authContext,
      permission: matchedPermission,
    }
  }

  // Page requests require at least one application access or read scope
  if (!hasRequiredScopes(authContext.scopes, PAGE_ACCESS_ALLOWED_SCOPES, 'any')) {
    if (input.appEntryUrl) {
      return {
        action: 'redirect',
        statusCode: 302,
        location: input.appEntryUrl,
        reason: 'INSUFFICIENT_PAGE_SCOPE',
      }
    }
    return {
      action: 'reject',
      statusCode: 403,
      code: 'INSUFFICIENT_SCOPE',
      message: 'Gateway token lacks page access scope',
    }
  }

  return {
    action: 'allow',
    auth: authContext,
    permission: null,
  }
}
