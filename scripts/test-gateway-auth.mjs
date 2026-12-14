import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import test from 'node:test'
import {
  assertGatewayJwtConfig,
  canonicalPageRedirect,
  decideGatewayAuth,
  gatewayAuthorizationHeader,
  parseGatewayBearerHeader,
  verifyGatewayJwt,
} from '../server/utils/gateway-auth.ts'

const { privateKey, publicKey } = generateKeyPairSync('ed25519')
const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' }).toString()
const config = { issuer: 'https://gateway.example', audience: 'nuxt-box', publicKeyPem }
const now = Math.floor(Date.now() / 1000)

function encode(value) {
  return Buffer.from(JSON.stringify(value)).toString('base64url')
}

function signedToken(claims, header = { alg: 'EdDSA', typ: 'JWT' }) {
  const input = `${encode(header)}.${encode(claims)}`
  return `${input}.${sign(null, Buffer.from(input), privateKey).toString('base64url')}`
}

function claims(overrides = {}) {
  return {
    iss: config.issuer,
    aud: config.audience,
    sub: 'appuser:42',
    iat: now,
    exp: now + 45,
    method: 'GET',
    path: '/apps/nuxt-box/api/tasks',
    ...overrides,
  }
}

function event({ method = 'GET', url = '/apps/nuxt-box/api/tasks', host = 'nuxt-box-abc.run.app', headers = {}, rawHeaders } = {}) {
  const lowerHeaders = { host, ...headers }
  return {
    node: { req: { method, url, headers: lowerHeaders, rawHeaders: rawHeaders ?? Object.entries(lowerHeaders).flatMap(([k, v]) => [k, String(v)]) } },
    context: {},
  }
}

const envNames = ['K_SERVICE', 'NUXT_BOX_GATEWAY_AUTH_MODE', 'NUXT_BOX_GATEWAY_ISSUER', 'NUXT_BOX_GATEWAY_AUDIENCE', 'NUXT_BOX_GATEWAY_PUBLIC_KEY_PEM']
const previousEnv = Object.fromEntries(envNames.map((name) => [name, process.env[name]]))

test('Cloud Run gateway auth contract', async (t) => {
  for (const name of envNames) delete process.env[name]
  process.env.K_SERVICE = 'nuxt-box-test'
  process.env.NUXT_BOX_GATEWAY_ISSUER = config.issuer
  process.env.NUXT_BOX_GATEWAY_AUDIENCE = config.audience
  process.env.NUXT_BOX_GATEWAY_PUBLIC_KEY_PEM = publicKeyPem

  await t.test('valid EdDSA request binds method and raw prefixed path, excluding query', async () => {
    const token = signedToken(claims({ method: 'POST' }))
    const request = event({ method: 'POST', url: '/apps/nuxt-box/api/tasks?tag=ai', headers: { 'x-gateway-authorization': `Bearer ${token}`, authorization: 'Bearer site-bot-jwt', userinfo: '{"id":999}', 'x-forwarded-user': 'untrusted' } })
    const result = await decideGatewayAuth(request)
    assert.equal(result.action, 'authorized')
    assert.deepEqual(result.identity, { sub: 'appuser:42', kind: 'appuser', id: '42', iat: now, exp: now + 45 })
    assert.equal(request.node.req.headers.userinfo, undefined)
    assert.equal(request.node.req.headers['x-forwarded-user'], undefined)
    assert.equal(request.node.req.headers.authorization, 'Bearer site-bot-jwt')
  })

  await t.test('valid user, guest, and signed anonymous subjects are accepted', async () => {
    for (const sub of ['appuser:7', `guest:${'A'.repeat(22)}`, 'anonymous']) {
      const token = signedToken(claims({ sub, method: 'GET', path: '/apps/nuxt-box/' }))
      assert.ok(await verifyGatewayJwt(token, config, 'GET', '/apps/nuxt-box/', now))
    }
  })

  await t.test('rejects bad signature, wrong issuer/audience, method, and route', async () => {
    const good = signedToken(claims())
    const [h, p, s] = good.split('.')
    const forged = `${h}.${p}.${s.slice(0, -1)}${s.endsWith('A') ? 'B' : 'A'}`
    assert.equal(await verifyGatewayJwt(forged, config, 'GET', '/apps/nuxt-box/api/tasks', now), null)
    assert.equal(await verifyGatewayJwt(signedToken(claims({ iss: 'https://wrong.example' })), config, 'GET', '/apps/nuxt-box/api/tasks', now), null)
    assert.equal(await verifyGatewayJwt(signedToken(claims({ aud: 'other-app' })), config, 'GET', '/apps/nuxt-box/api/tasks', now), null)
    assert.equal(await verifyGatewayJwt(signedToken(claims({ method: 'POST' })), config, 'GET', '/apps/nuxt-box/api/tasks', now), null)
    assert.equal(await verifyGatewayJwt(signedToken(claims({ path: '/api/tasks' })), config, 'GET', '/apps/nuxt-box/api/tasks', now), null)
  })

  await t.test('rejects expiry, future issue time, long TTL, and invalid subjects', async () => {
    for (const bad of [
      { exp: now - 10 },
      { iat: now + 20, exp: now + 30 },
      { exp: now + 61 },
      { sub: 'appuser:0' },
      { sub: 'appuser:01' },
      { sub: 'guest:short' },
      { sub: 'shared:team' },
    ]) {
      assert.equal(await verifyGatewayJwt(signedToken(claims(bad)), config, 'GET', '/apps/nuxt-box/api/tasks', now), null)
    }
  })

  await t.test('rejects repeated token use and duplicate/non-Bearer headers', async () => {
    const token = signedToken(claims({ path: '/apps/nuxt-box/tasks/replay' }))
    assert.ok(await verifyGatewayJwt(token, config, 'GET', '/apps/nuxt-box/tasks/replay', now))
    assert.equal(await verifyGatewayJwt(token, config, 'GET', '/apps/nuxt-box/tasks/replay', now), null)
    assert.equal(parseGatewayBearerHeader(token), null)
    assert.equal(parseGatewayBearerHeader(`Bearer ${token}`), token)
    assert.deepEqual(gatewayAuthorizationHeader({ rawHeaders: ['host', 'x', 'X-Gateway-Authorization', 'Bearer a.b.c', 'x-gateway-authorization', 'Bearer d.e.f'], headers: {} }), { kind: 'invalid' })
  })

  await t.test('rejects tokenless API and writes, safely redirects pages/assets, and refuses redirect loops', async () => {
    const api = await decideGatewayAuth(event({ method: 'GET', url: '/apps/nuxt-box/api/tasks' }))
    const write = await decideGatewayAuth(event({ method: 'POST', url: '/apps/nuxt-box/api/tasks' }))
    const root = await decideGatewayAuth(event({ method: 'GET', url: '/apps/nuxt-box/' }))
    const historical = await decideGatewayAuth(event({ method: 'HEAD', url: '/task-library/_nuxt/assets/app.js' }))
    const unsafe = await decideGatewayAuth(event({ method: 'GET', url: '/apps/nuxt-box/api/tasks?x=1' }))
    const loop = await decideGatewayAuth(event({ method: 'GET', url: '/apps/nuxt-box/', host: 'www.xianneng.top' }))
    assert.equal(api.action, 'reject')
    assert.equal(api.statusCode, 401)
    assert.equal(write.action, 'reject')
    assert.equal(write.statusCode, 401)
    assert.deepEqual(root, { action: 'redirect', location: 'https://www.xianneng.top/apps/nuxt-box/' })
    assert.deepEqual(historical, { action: 'redirect', location: 'https://www.xianneng.top/apps/nuxt-box/_nuxt/assets/app.js' })
    assert.equal(unsafe.action, 'reject')
    assert.equal(loop.action, 'reject')
  })

  await t.test('fails closed for missing config and preserves non-Cloud Run behavior', async () => {
    delete process.env.NUXT_BOX_GATEWAY_PUBLIC_KEY_PEM
    const missing = await decideGatewayAuth(event())
    assert.equal(missing.action, 'reject')
    assert.equal(missing.statusCode, 503)

    delete process.env.K_SERVICE
    delete process.env.NUXT_BOX_GATEWAY_AUTH_MODE
    const legacyEvent = event({ headers: { userinfo: '{"id":9}', authorization: 'Bearer site-bot-jwt' } })
    const legacy = await decideGatewayAuth(legacyEvent)
    assert.deepEqual(legacy, { action: 'pass' })
    assert.equal(legacyEvent.node.req.headers.userinfo, '{"id":9}')
    assert.equal(legacyEvent.node.req.headers.authorization, 'Bearer site-bot-jwt')
  })

  await t.test('explicit secure mode validates Ed25519 SPKI key and clears spoofed identity headers', async () => {
    process.env.NUXT_BOX_GATEWAY_AUTH_MODE = 'required'
    process.env.NUXT_BOX_GATEWAY_PUBLIC_KEY_PEM = publicKeyPem
    assert.equal(canonicalPageRedirect('/apps/nuxt-box/tasks/abc_123', 'cloud-run.example'), 'https://www.xianneng.top/apps/nuxt-box/tasks/abc_123')
    await assertGatewayJwtConfig(config)
    const token = signedToken(claims({ path: '/apps/nuxt-box/api/tasks' }))
    const request = event({ headers: { 'x-gateway-authorization': `Bearer ${token}`, userinfo: '{"id":999}', 'x-forwarded-user': 'forged', authorization: 'Bearer site-bot-jwt' } })
    const result = await decideGatewayAuth(request)
    assert.equal(result.action, 'authorized')
    assert.equal(request.node.req.headers.userinfo, undefined)
    assert.equal(request.node.req.headers['x-forwarded-user'], undefined)
    assert.equal(request.node.req.headers.authorization, 'Bearer site-bot-jwt')
    assert.equal(request.context.gatewayIdentity.sub, 'appuser:42')
  })
})

test.after(() => {
  for (const name of envNames) {
    if (previousEnv[name] === undefined) delete process.env[name]
    else process.env[name] = previousEnv[name]
  }
})
