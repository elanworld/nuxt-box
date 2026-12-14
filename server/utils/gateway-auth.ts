import type { H3Event } from 'h3'

export const NUXT_BOX_CANONICAL_ENTRY = 'https://www.xianneng.top/apps/nuxt-box/'
const CLOCK_SKEW_SECONDS = 5
const MAX_TOKEN_TTL_SECONDS = 60
const MAX_REPLAY_CACHE_ENTRIES = 20_000

const IDENTITY_HEADERS = [
  'userinfo',
  'x-forwarded-user',
  'x-forwarded-email',
  'x-forwarded-preferred-username',
  'x-auth-request-user',
  'x-auth-request-email',
  'x-user',
  'x-user-id',
  'x-app-user',
  'x-guest-id',
  'x-gateway-identity',
  'x-forwarded-access-token',
  'x-app-id',
]

export interface GatewayIdentity {
  sub: string
  kind: 'appuser' | 'guest' | 'anonymous'
  id?: string
  iat: number
  exp: number
}

export interface GatewayJwtConfig {
  issuer: string
  audience: string
  publicKeyPem: string
}

export type GatewayAuthDecision =
  | { action: 'pass' }
  | { action: 'authorized'; identity: GatewayIdentity }
  | { action: 'redirect'; location: string }
  | { action: 'reject'; statusCode: number; statusMessage: string }

function requiredEnvironment(name: string) {
  const value = process.env[name]?.trim()
  if (!value) throw new Error(`Missing ${name}`)
  return value
}

export function gatewaySecurityEnabled() {
  const mode = process.env.NUXT_BOX_GATEWAY_AUTH_MODE
  if (process.env.K_SERVICE) return true
  if (!mode) return false
  if (mode === 'required') return true
  throw new Error('NUXT_BOX_GATEWAY_AUTH_MODE must be "required" when set')
}

export function loadGatewayJwtConfig(): GatewayJwtConfig {
  return {
    issuer: requiredEnvironment('NUXT_BOX_GATEWAY_ISSUER'),
    audience: requiredEnvironment('NUXT_BOX_GATEWAY_AUDIENCE'),
    publicKeyPem: requiredEnvironment('NUXT_BOX_GATEWAY_PUBLIC_KEY_PEM'),
  }
}

export function clearUntrustedIdentityHeaders(event: H3Event) {
  const headers = event.node.req.headers
  for (const name of IDENTITY_HEADERS) delete headers[name]
  const rawHeaders = event.node.req.rawHeaders
  if (rawHeaders) {
    const sanitized: string[] = []
    for (let i = 0; i + 1 < rawHeaders.length; i += 2) {
      if (!IDENTITY_HEADERS.includes(rawHeaders[i].toLowerCase())) sanitized.push(rawHeaders[i], rawHeaders[i + 1])
    }
    event.node.req.rawHeaders = sanitized
  }
}

function decodeBase64Url(segment: string) {
  if (!segment || !/^[A-Za-z0-9_-]+$/.test(segment) || segment.length % 4 === 1) {
    throw new Error('Invalid base64url segment')
  }
  const base64 = segment.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (segment.length % 4)) % 4)
  const binary = atob(base64)
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

function decodeJson(segment: string) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(segment))) as Record<string, unknown>
}

function isAllowedSubject(sub: unknown): sub is string {
  if (sub === 'anonymous') return true
  if (typeof sub !== 'string') return false
  return /^appuser:[1-9][0-9]{0,19}$/.test(sub) || /^guest:[A-Za-z0-9_-]{22,128}$/.test(sub)
}

function identityFromSubject(sub: string, iat: number, exp: number): GatewayIdentity {
  if (sub === 'anonymous') return { sub, kind: 'anonymous', iat, exp }
  if (sub.startsWith('appuser:')) return { sub, kind: 'appuser', id: sub.slice('appuser:'.length), iat, exp }
  return { sub, kind: 'guest', id: sub.slice('guest:'.length), iat, exp }
}

function decodePemPublicKey(pem: string) {
  const normalized = pem.replace(/\\n/g, '\n').trim()
  const match = normalized.match(/^-----BEGIN PUBLIC KEY-----\s*([A-Za-z0-9+/=\s]+)\s*-----END PUBLIC KEY-----$/)
  if (!match) throw new Error('NUXT_BOX_GATEWAY_PUBLIC_KEY_PEM must be a SPKI public-key PEM')
  const body = match[1].replace(/\s/g, '')
  if (!body || body.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(body)) {
    throw new Error('Invalid public-key PEM encoding')
  }
  const binary = atob(body)
  return Uint8Array.from(binary, (char) => char.charCodeAt(0))
}

let cachedPem: string | undefined
let cachedKey: Promise<CryptoKey> | undefined
const seenSignatures = new Map<string, number>()
let lastReplayPruneSecond = 0

function importPublicKey(pem: string) {
  if (cachedPem !== pem || !cachedKey) {
    cachedPem = pem
    cachedKey = crypto.subtle.importKey('spki', decodePemPublicKey(pem), { name: 'Ed25519' }, false, ['verify'])
  }
  return cachedKey
}

export async function assertGatewayJwtConfig(config: GatewayJwtConfig) {
  const key = await importPublicKey(config.publicKeyPem)
  if (key.algorithm.name !== 'Ed25519') throw new Error('Gateway key must be Ed25519')
}

export async function verifyGatewayJwt(
  token: string,
  config: GatewayJwtConfig,
  method: string,
  pathname: string,
  nowSeconds = Math.floor(Date.now() / 1000),
): Promise<GatewayIdentity | null> {
  try {
    const parts = token.split('.')
    if (parts.length !== 3) return null
    const [encodedHeader, encodedPayload, encodedSignature] = parts
    const header = decodeJson(encodedHeader)
    if (header.alg !== 'EdDSA' || (header.typ !== undefined && header.typ !== 'JWT')) return null
    if (Object.keys(header).some((key) => !['alg', 'typ'].includes(key))) return null

    const claims = decodeJson(encodedPayload)
    const allowedClaims = ['iss', 'aud', 'sub', 'iat', 'exp', 'jti', 'method', 'path']
    if (Object.keys(claims).some((key) => !allowedClaims.includes(key))) return null
    if (claims.iss !== config.issuer || claims.aud !== config.audience) return null
    if (claims.method !== method || claims.path !== pathname) return null
    if (!isAllowedSubject(claims.sub)) return null
    if (!Number.isSafeInteger(claims.iat) || !Number.isSafeInteger(claims.exp)) return null

    const iat = claims.iat as number
    const exp = claims.exp as number
    if (exp <= iat || exp - iat > MAX_TOKEN_TTL_SECONDS) return null
    if (iat > nowSeconds + CLOCK_SKEW_SECONDS || exp <= nowSeconds - CLOCK_SKEW_SECONDS) return null
    if (!/^[A-Z]+$/.test(method) || !pathname.startsWith('/') || /[?#\\]/.test(pathname)) return null

    const signature = decodeBase64Url(encodedSignature)
    if (signature.length !== 64) return null
    // JWT base64url segments must use zero padding bits. Alternate encodings
    // of the same signature would otherwise bypass the replay check.
    if (!'AQgw'.includes(encodedSignature.at(-1) ?? '')) return null
    const key = await importPublicKey(config.publicKeyPem)
    const signingInput = new TextEncoder().encode(`${encodedHeader}.${encodedPayload}`)
    const valid = await crypto.subtle.verify({ name: 'Ed25519' }, key, signature, signingInput)
    if (!valid) return null

    if (nowSeconds > lastReplayPruneSecond) {
      for (const [seenSignature, seenExp] of seenSignatures) {
        if (seenExp <= nowSeconds - CLOCK_SKEW_SECONDS) seenSignatures.delete(seenSignature)
      }
      lastReplayPruneSecond = nowSeconds
    }
    if (seenSignatures.has(encodedSignature) || seenSignatures.size >= MAX_REPLAY_CACHE_ENTRIES) return null
    seenSignatures.set(encodedSignature, exp)
    return identityFromSubject(claims.sub, iat, exp)
  } catch {
    return null
  }
}

export function gatewayAuthorizationHeader(request: { rawHeaders?: string[]; headers: Record<string, unknown> }) {
  const raw = request.rawHeaders ?? []
  const values: string[] = []
  for (let i = 0; i + 1 < raw.length; i += 2) {
    if (raw[i].toLowerCase() === 'x-gateway-authorization') values.push(raw[i + 1])
  }
  if (raw.length > 0) return values.length === 0 ? { kind: 'missing' as const } : values.length === 1 && values[0] ? { kind: 'single' as const, value: values[0] } : { kind: 'invalid' as const }
  const value = request.headers['x-gateway-authorization']
  if (value === undefined) return { kind: 'missing' as const }
  return typeof value === 'string' && value.length > 0 && !value.includes(',')
    ? { kind: 'single' as const, value }
    : { kind: 'invalid' as const }
}

export function parseGatewayBearerHeader(value: string) {
  const match = /^Bearer ([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/i.exec(value)
  return match?.[1] ?? null
}

function isSafePageSuffix(suffix: string) {
  if (suffix === '/') return true
  if (/^\/tasks\/[A-Za-z0-9_-]{1,128}$/.test(suffix)) return true
  if (suffix === '/favicon.ico' || suffix === '/robots.txt') return true
  if (/^\/_nuxt(?:\/[A-Za-z0-9._~!$&'()*+,;=:@%-]+)+$/.test(suffix)) return true
  return false
}

export function canonicalPageRedirect(pathname: string, requestHost: string) {
  const canonical = new URL(NUXT_BOX_CANONICAL_ENTRY)
  if (requestHost.toLowerCase().split(':')[0] === canonical.hostname.toLowerCase()) return null

  let suffix: string | undefined
  const prefixes = ['/apps/nuxt-box', '/task-library']
  if (pathname === '/') suffix = '/'
  for (const prefix of prefixes) {
    if (pathname === prefix || pathname === `${prefix}/`) suffix = '/'
    else if (pathname.startsWith(`${prefix}/`)) suffix = pathname.slice(prefix.length)
  }
  if (!suffix || !isSafePageSuffix(suffix)) return null
  return new URL(suffix.slice(1), canonical).toString()
}

function requestPathname(requestUrl: string | undefined) {
  if (!requestUrl || !requestUrl.startsWith('/') || requestUrl.startsWith('//')) return null
  try {
    const url = new URL(requestUrl, 'http://nuxt-box.internal')
    const question = requestUrl.indexOf('?')
    const rawPath = question < 0 ? requestUrl : requestUrl.slice(0, question)
    if (rawPath.includes('#') || rawPath.includes('\\')) return null
    return url.origin === 'http://nuxt-box.internal' && url.pathname === rawPath ? rawPath : null
  } catch {
    return null
  }
}

export async function decideGatewayAuth(event: H3Event): Promise<GatewayAuthDecision> {
  let enabled: boolean
  try {
    enabled = gatewaySecurityEnabled()
  } catch {
    return { action: 'reject', statusCode: 503, statusMessage: 'Gateway authentication is misconfigured' }
  }
  if (!enabled) return { action: 'pass' }

  let config: GatewayJwtConfig
  try {
    config = loadGatewayJwtConfig()
    await assertGatewayJwtConfig(config)
  } catch {
    return { action: 'reject', statusCode: 503, statusMessage: 'Gateway authentication is unavailable' }
  }

  clearUntrustedIdentityHeaders(event)
  const request = event.node.req
  const method = request.method ?? ''
  const pathname = requestPathname(request.url)
  if (!pathname || !/^[A-Z]+$/.test(method)) {
    return { action: 'reject', statusCode: 400, statusMessage: 'Invalid request target' }
  }

  const authorization = gatewayAuthorizationHeader(request)
  if (authorization.kind === 'invalid') {
    return { action: 'reject', statusCode: 400, statusMessage: 'Invalid gateway authorization header' }
  }
  if (authorization.kind === 'single') {
    const token = parseGatewayBearerHeader(authorization.value)
    if (!token) return { action: 'reject', statusCode: 400, statusMessage: 'Invalid gateway authorization scheme' }
    const identity = await verifyGatewayJwt(token, config, method, pathname)
    if (!identity) return { action: 'reject', statusCode: 401, statusMessage: 'Invalid gateway authorization' }
    event.context.gatewayIdentity = identity
    return { action: 'authorized', identity }
  }

  if (method === 'GET' || method === 'HEAD') {
    const target = canonicalPageRedirect(pathname, request.headers.host ?? '')
    if (target) return { action: 'redirect', location: target }
  }
  return { action: 'reject', statusCode: 401, statusMessage: 'Gateway authorization required' }
}
