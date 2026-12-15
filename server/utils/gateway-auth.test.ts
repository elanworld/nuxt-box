import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPair, exportSPKI, SignJWT } from 'jose'
import {
  evaluateGatewayRequest,
  extractGatewayToken,
  hasRequiredScopes,
  verifyGatewayJwt,
} from './gateway-auth'
import { getAppBaseUrl, getGatewayAuthSettings, normalizeBaseUrl } from './config'
import { classifyDatabaseError } from '../database/drivers/db-postgres'

const TEST_ISSUER = 'https://www.xianneng.top'
const TEST_AUDIENCE = 'nuxt-box'
const TEST_ENTRY_URL = 'https://www.xianneng.top/apps/nuxt-box/'

test('extractGatewayToken supports Bearer prefix and compact JWS', () => {
  assert.equal(extractGatewayToken('Bearer a.b.c'), 'a.b.c')
  assert.equal(extractGatewayToken('bearer a.b.c'), 'a.b.c')
  assert.equal(extractGatewayToken('a.b.c'), 'a.b.c')
  assert.equal(extractGatewayToken(''), null)
  assert.equal(extractGatewayToken('Basic dXNlcjpwYXNz'), null)
})

test('hasRequiredScopes supports exact, namespace wildcard, and global wildcard', () => {
  assert.equal(hasRequiredScopes(['tasks:read'], ['tasks:read']), true)
  assert.equal(hasRequiredScopes(['tasks:read'], ['tasks:write']), false)
  assert.equal(hasRequiredScopes(['tasks:*'], ['tasks:read', 'tasks:write']), true)
  assert.equal(hasRequiredScopes(['nuxt-box:*'], ['tasks:write']), true)
  assert.equal(hasRequiredScopes(['*'], ['tasks:write']), true)
  assert.equal(hasRequiredScopes(['tasks:read'], ['nuxt-box:access', 'tasks:read'], 'any'), true)
})

test('verifyGatewayJwt validates EdDSA signature, issuer, audience, expiry, and scopes', async () => {
  const { publicKey, privateKey } = await generateKeyPair('EdDSA')
  const { privateKey: wrongPrivateKey } = await generateKeyPair('EdDSA')
  const spki = await exportSPKI(publicKey)

  const settings = getGatewayAuthSettings({
    NODE_ENV: 'production',
    GATEWAY_JWT_PUBLIC_KEY: spki,
    GATEWAY_JWT_ALGORITHMS: 'EdDSA',
    GATEWAY_JWT_ISSUER: TEST_ISSUER,
    GATEWAY_JWT_AUDIENCE: TEST_AUDIENCE,
  })

  const signEd = (
    claims: Record<string, unknown>,
    opts: { key?: typeof privateKey; iss?: string; aud?: string; exp?: string | number } = {},
  ) =>
    new SignJWT(claims)
      .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
      .setIssuer(opts.iss ?? TEST_ISSUER)
      .setAudience(opts.aud ?? TEST_AUDIENCE)
      .setSubject('user-1001')
      .setIssuedAt()
      .setExpirationTime(opts.exp ?? '10m')
      .sign(opts.key ?? privateKey)

  const valid = await signEd({ scope: 'nuxt-box:access tasks:read tasks:write' })
  const ctx = await verifyGatewayJwt(valid, settings)
  assert.equal(ctx.iss, TEST_ISSUER)
  assert.equal(ctx.aud, TEST_AUDIENCE)
  assert.deepEqual(ctx.scopes, ['nuxt-box:access', 'tasks:read', 'tasks:write'])

  await assert.rejects(() => verifyGatewayJwt(valid.slice(0, -4) + 'AAAA', settings))
  const wrongKeyToken = await signEd({ scope: 'tasks:read' }, { key: wrongPrivateKey })
  await assert.rejects(() => verifyGatewayJwt(wrongKeyToken, settings))

  const wrongIssuer = await signEd({ scope: 'tasks:read' }, { iss: 'https://evil.example.com' })
  await assert.rejects(() => verifyGatewayJwt(wrongIssuer, settings))

  const wrongAudience = await signEd({ scope: 'tasks:read' }, { aud: 'other-app' })
  await assert.rejects(() => verifyGatewayJwt(wrongAudience, settings))

  const expired = await signEd({ scope: 'tasks:read' }, { exp: Math.floor(Date.now() / 1000) - 120 })
  await assert.rejects(() => verifyGatewayJwt(expired, settings))

  const noScope = await signEd({})
  await assert.rejects(() => verifyGatewayJwt(noScope, settings))

  const unsignedHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
  const unsignedPayload = Buffer.from(
    JSON.stringify({ iss: TEST_ISSUER, aud: TEST_AUDIENCE, exp: Math.floor(Date.now() / 1000) + 600, scope: '*' }),
  ).toString('base64url')
  await assert.rejects(() => verifyGatewayJwt(`${unsignedHeader}.${unsignedPayload}.`, settings))
})

test('verifyGatewayJwt supports EdDSA public keys pasted as multiline PEM, escaped \\n, space-flattened PEM, or raw Base64', async () => {
  const { publicKey, privateKey } = await generateKeyPair('EdDSA')
  const spki = await exportSPKI(publicKey)
  const escapedOneLine = spki.trim().replace(/\n/g, '\\n')
  const spaceFlattened = spki.trim().replace(/\n+/g, ' ')
  const rawBase64Only = spki
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '')

  const token = await new SignJWT({ scope: 'nuxt-box:access tasks:read tasks:write' })
    .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
    .setIssuer(TEST_ISSUER)
    .setAudience(TEST_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(privateKey)

  for (const keyVariant of [spki, escapedOneLine, spaceFlattened, rawBase64Only]) {
    const settings = getGatewayAuthSettings({
      NODE_ENV: 'production',
      GATEWAY_JWT_PUBLIC_KEY: keyVariant,
      GATEWAY_JWT_ALGORITHMS: 'EdDSA',
      GATEWAY_JWT_ISSUER: TEST_ISSUER,
      GATEWAY_JWT_AUDIENCE: TEST_AUDIENCE,
    })
    assert.ok(settings.jwtPublicKey?.startsWith('-----BEGIN PUBLIC KEY-----\n'))
    const ctx = await verifyGatewayJwt(token, settings)
    assert.deepEqual(ctx.scopes, ['nuxt-box:access', 'tasks:read', 'tasks:write'])
  }
})

test('production EdDSA config enforces 302/401/403, validates scopes, rejects HS256, and returns 503 for malformed key', async () => {
  const { publicKey, privateKey } = await generateKeyPair('EdDSA')
  const spki = await exportSPKI(publicKey)
  const prodEnv = {
    NODE_ENV: 'production',
    NUXT_APP_BASE_URL: '/apps/nuxt-box/',
    APP_ENTRY_URL: TEST_ENTRY_URL,
    GATEWAY_JWT_PUBLIC_KEY: spki,
    GATEWAY_JWT_ALGORITHMS: 'EdDSA',
    GATEWAY_JWT_ISSUER: TEST_ISSUER,
    GATEWAY_JWT_AUDIENCE: TEST_AUDIENCE,
  }

  assert.equal(getGatewayAuthSettings(prodEnv).devPreviewAuthEnabled, false)

  // Unauthenticated page -> HTTP 302 redirect to APP_ENTRY_URL
  const pageUnauth = await evaluateGatewayRequest({
    method: 'GET',
    pathname: '/apps/nuxt-box/',
    baseUrl: '/apps/nuxt-box/',
    headerValue: null,
    appEntryUrl: TEST_ENTRY_URL,
    env: prodEnv,
  })
  assert.equal(pageUnauth.action, 'redirect')
  if (pageUnauth.action === 'redirect') {
    assert.equal(pageUnauth.statusCode, 302)
    assert.equal(pageUnauth.location, TEST_ENTRY_URL)
  }

  // Unauthenticated API -> HTTP 401
  const apiUnauth = await evaluateGatewayRequest({
    method: 'GET',
    pathname: '/apps/nuxt-box/api/tasks',
    baseUrl: '/apps/nuxt-box/',
    headerValue: null,
    appEntryUrl: TEST_ENTRY_URL,
    env: prodEnv,
  })
  assert.equal(apiUnauth.action, 'reject')
  if (apiUnauth.action === 'reject') {
    assert.equal(apiUnauth.statusCode, 401)
  }

  // Public health endpoint -> allowed without token
  const healthPublic = await evaluateGatewayRequest({
    method: 'GET',
    pathname: '/apps/nuxt-box/api/health',
    baseUrl: '/apps/nuxt-box/',
    headerValue: null,
    appEntryUrl: TEST_ENTRY_URL,
    env: prodEnv,
  })
  assert.equal(healthPublic.action, 'allow')

  const signEdDsa = (scope: string) =>
    new SignJWT({ scope })
      .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
      .setIssuer(TEST_ISSUER)
      .setAudience(TEST_AUDIENCE)
      .setSubject('gw-user-1')
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey)

  const accessToken = await signEdDsa('nuxt-box:access')
  const pageOk = await evaluateGatewayRequest({
    method: 'GET',
    pathname: '/apps/nuxt-box/',
    baseUrl: '/apps/nuxt-box/',
    headerValue: `Bearer ${accessToken}`,
    appEntryUrl: TEST_ENTRY_URL,
    env: prodEnv,
  })
  assert.equal(pageOk.action, 'allow')

  const readToken = await signEdDsa('tasks:read')
  const readOk = await evaluateGatewayRequest({
    method: 'GET',
    pathname: '/apps/nuxt-box/api/tasks',
    baseUrl: '/apps/nuxt-box/',
    headerValue: `Bearer ${readToken}`,
    appEntryUrl: TEST_ENTRY_URL,
    env: prodEnv,
  })
  assert.equal(readOk.action, 'allow')

  const writeForbidden = await evaluateGatewayRequest({
    method: 'POST',
    pathname: '/apps/nuxt-box/api/tasks',
    baseUrl: '/apps/nuxt-box/',
    headerValue: `Bearer ${readToken}`,
    appEntryUrl: TEST_ENTRY_URL,
    env: prodEnv,
  })
  assert.equal(writeForbidden.action, 'reject')
  if (writeForbidden.action === 'reject') {
    assert.equal(writeForbidden.statusCode, 403)
  }

  const writeToken = await signEdDsa('tasks:write')
  const writeOk = await evaluateGatewayRequest({
    method: 'POST',
    pathname: '/apps/nuxt-box/api/tasks',
    baseUrl: '/apps/nuxt-box/',
    headerValue: `Bearer ${writeToken}`,
    appEntryUrl: TEST_ENTRY_URL,
    env: prodEnv,
  })
  assert.equal(writeOk.action, 'allow')

  const hsToken = await new SignJWT({ scope: 'nuxt-box:access tasks:read tasks:write' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(TEST_ISSUER)
    .setAudience(TEST_AUDIENCE)
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(new TextEncoder().encode('symmetric-secret-not-allowed-for-eddsa!'))
  const wrongAlg = await evaluateGatewayRequest({
    method: 'GET',
    pathname: '/apps/nuxt-box/api/tasks',
    baseUrl: '/apps/nuxt-box/',
    headerValue: `Bearer ${hsToken}`,
    appEntryUrl: TEST_ENTRY_URL,
    env: prodEnv,
  })
  assert.equal(wrongAlg.action, 'reject')
  if (wrongAlg.action === 'reject') {
    assert.equal(wrongAlg.statusCode, 401)
    assert.equal(wrongAlg.code, 'INVALID_TOKEN_ALG')
  }

  const badKeyEnv = { ...prodEnv, GATEWAY_JWT_PUBLIC_KEY: '-----BEGIN PUBLIC KEY-----\nINVALID\n-----END PUBLIC KEY-----' }
  const badKeyRes = await evaluateGatewayRequest({
    method: 'GET',
    pathname: '/apps/nuxt-box/api/tasks',
    baseUrl: '/apps/nuxt-box/',
    headerValue: `Bearer ${readToken}`,
    appEntryUrl: TEST_ENTRY_URL,
    env: badKeyEnv,
  })
  assert.equal(badKeyRes.action, 'reject')
  if (badKeyRes.action === 'reject') {
    assert.equal(badKeyRes.statusCode, 503)
    assert.equal(badKeyRes.code, 'GATEWAY_KEY_INVALID')
  }
})

test('normalizeBaseUrl migrates legacy /task-library/ to /apps/nuxt-box/ while preserving /', () => {
  assert.equal(normalizeBaseUrl(undefined), '/apps/nuxt-box/')
  assert.equal(normalizeBaseUrl('/task-library/'), '/apps/nuxt-box/')
  assert.equal(normalizeBaseUrl('/task-library'), '/apps/nuxt-box/')
  assert.equal(normalizeBaseUrl('/apps/nuxt-box'), '/apps/nuxt-box/')
  assert.equal(normalizeBaseUrl('/'), '/')
  assert.ok(getAppBaseUrl().startsWith('/'))
})

test('classifyDatabaseError distinguishes TLS, network, auth, and migration errors and redacts sensitive targets', () => {
  const tlsUnsupported = classifyDatabaseError(new Error('The server does not support SSL connections'))
  assert.equal(tlsUnsupported.category, 'tls')
  assert.equal(tlsUnsupported.code, 'TLS_NOT_SUPPORTED')

  const tlsCert = classifyDatabaseError(
    Object.assign(new Error('self-signed certificate from db.example.com'), { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }),
  )
  assert.equal(tlsCert.category, 'tls')
  assert.equal(tlsCert.code, 'DEPTH_ZERO_SELF_SIGNED_CERT')
  assert.ok(!tlsCert.reason.includes('db.example.com'))

  const network = classifyDatabaseError(
    Object.assign(new Error('connect ECONNREFUSED 10.20.30.40:5432'), { code: 'ECONNREFUSED' }),
  )
  assert.equal(network.category, 'network')
  assert.equal(network.code, 'ECONNREFUSED')
  assert.ok(!network.reason.includes('10.20.30.40'))

  const auth = classifyDatabaseError(
    Object.assign(new Error('no pg_hba.conf entry for host "10.20.30.40"'), { code: '28000' }),
  )
  assert.equal(auth.category, 'auth')
  assert.equal(auth.code, '28000')
  assert.ok(auth.reason.includes('pg_hba.conf'))
  assert.ok(!auth.reason.includes('10.20.30.40'))

  const migration = classifyDatabaseError(
    Object.assign(new Error('relation "tasks" already exists'), { phase: 'migration', code: '42P07' }),
  )
  assert.equal(migration.category, 'migration')
  assert.equal(migration.code, '42P07')
})
