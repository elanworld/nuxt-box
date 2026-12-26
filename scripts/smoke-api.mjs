import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { setTimeout as sleep } from 'node:timers/promises'
import { exportSPKI, generateKeyPair, SignJWT } from 'jose'

const port = 3765
const baseUrl = process.env.NUXT_APP_BASE_URL || '/apps/nuxt-box/'
const normalizedBase = baseUrl === '/' ? '' : baseUrl.replace(/\/+$/, '')
const origin = `http://127.0.0.1:${port}`
const base = `${origin}${normalizedBase}`

const jwtIssuer = process.env.GATEWAY_JWT_ISSUER || 'https://www.xianneng.top'
const jwtAudience = process.env.GATEWAY_JWT_AUDIENCE || 'nuxt-box'
const appEntryUrl = process.env.APP_ENTRY_URL || 'https://www.xianneng.top/apps/nuxt-box/'
const devDbDir = '.data/dev-pglite'

rmSync(devDbDir, { recursive: true, force: true })

const { publicKey, privateKey } = await generateKeyPair('EdDSA')
const publicKeySpki = await exportSPKI(publicKey)

async function mintEdDsaJwt(scope, overrides = {}) {
  const jwt = new SignJWT({ scope })
    .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
    .setIssuer(overrides.iss ?? jwtIssuer)
    .setAudience(overrides.aud ?? jwtAudience)
    .setSubject('smoke-tester')
    .setIssuedAt()
    .setExpirationTime(overrides.exp ?? '10m')
  return jwt.sign(privateKey)
}

async function mintHs256Jwt(scope) {
  return new SignJWT({ scope })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer(jwtIssuer)
    .setAudience(jwtAudience)
    .setSubject('smoke-tester')
    .setIssuedAt()
    .setExpirationTime('10m')
    .sign(new TextEncoder().encode('wrong-algorithm-symmetric-secret-32bytes!'))
}

const childEnv = {
  ...process.env,
  NODE_ENV: 'test',
  DEV_FORCE_PGLITE: 'true',
  PORT: String(port),
  HOST: '127.0.0.1',
  DATABASE_URL: '',
  SQL_HOST: '',
  SQL_USER: '',
  SQL_PASSWORD: '',
  SQL_DB_NAME: '',
  NUXT_APP_BASE_URL: baseUrl,
  APP_ENTRY_URL: appEntryUrl,
  GATEWAY_JWT_PUBLIC_KEY: publicKeySpki,
  GATEWAY_JWT_ALGORITHMS: 'EdDSA',
  GATEWAY_JWT_ISSUER: jwtIssuer,
  GATEWAY_JWT_AUDIENCE: jwtAudience,
}

const child = spawn('node', ['.output/server/index.mjs'], {
  cwd: new URL('..', import.meta.url).pathname,
  env: childEnv,
  stdio: ['ignore', 'pipe', 'pipe'],
})

let stderrBuf = ''
child.stderr.on('data', (chunk) => {
  stderrBuf += chunk.toString()
})

async function waitReady() {
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`${base}/api/health`)
      if (res.ok) return
    } catch {
      // retry
    }
    await sleep(250)
  }
  throw new Error(`Server did not become ready at ${base}/api/health\n${stderrBuf}`)
}

async function run() {
  const results = []
  try {
    await waitReady()

    const healthRes = await fetch(`${base}/api/health`)
    const healthJson = await healthRes.json()
    if (!healthRes.ok || !healthJson.ok || healthJson.database !== 'ok' || healthJson.baseURL !== baseUrl) {
      throw new Error(`health check failed: ${healthRes.status} ${JSON.stringify(healthJson)}`)
    }
    results.push(`GET ${normalizedBase}/api/health -> ${healthRes.status} (database=${healthJson.database}, baseURL=${healthJson.baseURL})`)

    const unauthPageRes = await fetch(`${base}/`, { redirect: 'manual' })
    if (unauthPageRes.status !== 302 || unauthPageRes.headers.get('location') !== appEntryUrl) {
      throw new Error(
        `expected 302 redirect to ${appEntryUrl}, got ${unauthPageRes.status} -> ${unauthPageRes.headers.get('location')}`,
      )
    }
    results.push(`GET ${normalizedBase}/ (unauth) -> ${unauthPageRes.status} Location=${unauthPageRes.headers.get('location')}`)

    const unauthDetailPageRes = await fetch(`${base}/tasks/smoke-id`, { redirect: 'manual' })
    if (unauthDetailPageRes.status !== 302 || unauthDetailPageRes.headers.get('location') !== appEntryUrl) {
      throw new Error(
        `expected 302 redirect for detail page, got ${unauthDetailPageRes.status} -> ${unauthDetailPageRes.headers.get('location')}`,
      )
    }
    results.push(`GET ${normalizedBase}/tasks/smoke-id (unauth) -> ${unauthDetailPageRes.status} Location=${unauthDetailPageRes.headers.get('location')}`)

    const unauthApiRes = await fetch(`${base}/api/tasks`, { redirect: 'manual' })
    if (unauthApiRes.status !== 401) {
      throw new Error(`expected 401 for unauth /api/tasks, got ${unauthApiRes.status}`)
    }
    results.push(`GET ${normalizedBase}/api/tasks (unauth) -> ${unauthApiRes.status}`)

    const unknownApiRes = await fetch(`${base}/api/undeclared-endpoint`, { redirect: 'manual' })
    if (unknownApiRes.status !== 401) {
      throw new Error(`expected 401 for undeclared API, got ${unknownApiRes.status}`)
    }
    results.push(`GET ${normalizedBase}/api/undeclared-endpoint (unauth) -> ${unknownApiRes.status}`)

    const hsToken = await mintHs256Jwt('nuxt-box:access tasks:read tasks:write')
    const wrongAlgRes = await fetch(`${base}/api/tasks`, {
      headers: { 'X-Gateway-Authorization': `Bearer ${hsToken}` },
    })
    const wrongAlgBody = await wrongAlgRes.json().catch(() => ({}))
    if (wrongAlgRes.status !== 401 || wrongAlgBody?.data?.code !== 'INVALID_TOKEN_ALG') {
      throw new Error(`expected 401 INVALID_TOKEN_ALG for HS256 token, got ${wrongAlgRes.status} ${JSON.stringify(wrongAlgBody)}`)
    }
    results.push(`GET ${normalizedBase}/api/tasks (HS256 alg) -> ${wrongAlgRes.status} (${wrongAlgBody?.data?.code})`)

    const badAudToken = await mintEdDsaJwt('tasks:read tasks:write', { aud: 'other-service' })
    const badAudRes = await fetch(`${base}/api/tasks`, {
      headers: { 'X-Gateway-Authorization': `Bearer ${badAudToken}` },
    })
    if (badAudRes.status !== 401) {
      throw new Error(`expected 401 for wrong audience token, got ${badAudRes.status}`)
    }
    results.push(`GET ${normalizedBase}/api/tasks (EdDSA wrong aud) -> ${badAudRes.status}`)

    const pageOnlyToken = await mintEdDsaJwt('nuxt-box:access')
    const authPageRes = await fetch(`${base}/`, {
      headers: { 'X-Gateway-Authorization': `Bearer ${pageOnlyToken}` },
      redirect: 'manual',
    })
    if (authPageRes.status !== 200) {
      throw new Error(`expected 200 for authorized page, got ${authPageRes.status}`)
    }
    const html = await authPageRes.text()
    const assetPrefix = `${normalizedBase}/_nuxt/`
    const assetMatch = html.match(new RegExp(`${assetPrefix.replace(/\//g, '\\/')}[^"'\\s>]+\\.(?:js|css)`))
    if (!assetMatch) {
      throw new Error(`expected HTML to reference static asset under ${assetPrefix}`)
    }
    const assetPath = assetMatch[0]
    const assetRes = await fetch(`${origin}${assetPath}`)
    if (assetRes.status !== 200) {
      throw new Error(`expected 200 for static asset ${assetPath}, got ${assetRes.status}`)
    }
    results.push(`GET ${normalizedBase}/ (EdDSA nuxt-box:access) -> ${authPageRes.status}`)
    results.push(`GET ${assetPath} (static asset) -> ${assetRes.status}`)

    const readOnlyToken = await mintEdDsaJwt('tasks:read')
    const readHeaders = { 'X-Gateway-Authorization': `Bearer ${readOnlyToken}` }
    const readListRes = await fetch(`${base}/api/tasks`, { headers: readHeaders })
    if (!readListRes.ok) {
      throw new Error(`read-only list failed: ${readListRes.status}`)
    }
    results.push(`GET ${normalizedBase}/api/tasks (EdDSA tasks:read) -> ${readListRes.status}`)

    const unauthWrite = await fetch(`${base}/api/tasks`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Should be forbidden' }),
    })
    if (unauthWrite.status !== 401) {
      throw new Error(`expected 401 for POST without Gin assertion, got ${unauthWrite.status}`)
    }
    results.push(`POST ${normalizedBase}/api/tasks (without Gin assertion) -> ${unauthWrite.status}`)

    const fullToken = await mintEdDsaJwt('nuxt-box:access tasks:read tasks:write')
    const authHeaders = {
      'X-Gateway-Authorization': `Bearer ${fullToken}`,
      'Content-Type': 'application/json',
    }

    const createRes = await fetch(`${base}/api/tasks`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        title: 'Smoke task PG EdDSA',
        description: 'PostgreSQL API smoke with EdDSA',
        tags: ['backend', 'pg'],
        priority: 'high',
        status: 'doing',
        message: '创建冒烟任务',
      }),
    })
    if (!createRes.ok) {
      throw new Error(`create failed: ${createRes.status} ${await createRes.text()}`)
    }
    const created = await createRes.json()
    const id = created.task.id
    results.push(`POST ${normalizedBase}/api/tasks (EdDSA tasks:write) -> ${createRes.status}`)

    const pauseRes = await fetch(`${base}/api/tasks/${id}`, {
      method: 'PATCH',
      headers: authHeaders,
      body: JSON.stringify({ status: 'paused', message: '冒烟暂停' }),
    })
    if (!pauseRes.ok) {
      throw new Error(`pause patch failed: ${pauseRes.status} ${await pauseRes.text()}`)
    }
    results.push(`PATCH ${normalizedBase}/api/tasks/:id (EdDSA tasks:write) -> ${pauseRes.status}`)

    const detailRes = await fetch(`${base}/api/tasks/${id}`, {
      headers: { 'X-Gateway-Authorization': `Bearer ${fullToken}` },
    })
    const detail = await detailRes.json()
    if (detail.updates.length < 2) {
      throw new Error('expected at least 2 updates in history')
    }
    results.push(`GET ${normalizedBase}/api/tasks/:id (EdDSA tasks:read) -> ${detailRes.status}`)

    const deleteRes = await fetch(`${base}/api/tasks/${id}`, {
      method: 'DELETE',
      headers: authHeaders,
    })
    if (!deleteRes.ok) {
      throw new Error(`delete failed: ${deleteRes.status} ${await deleteRes.text()}`)
    }
    results.push(`DELETE ${normalizedBase}/api/tasks/:id (EdDSA tasks:write) -> ${deleteRes.status}`)

    const goneRes = await fetch(`${base}/api/tasks/${id}`, {
      headers: { 'X-Gateway-Authorization': `Bearer ${fullToken}` },
    })
    if (goneRes.status !== 404) {
      throw new Error(`expected 404 after delete, got ${goneRes.status}`)
    }
    results.push(`GET ${normalizedBase}/api/tasks/:id (after delete) -> ${goneRes.status}`)

    console.log(results.join('\n'))
    console.log(`smoke-api (${baseUrl}): ok`)
  } finally {
    child.kill('SIGTERM')
    rmSync(devDbDir, { recursive: true, force: true })
  }
}

run().catch((err) => {
  child.kill('SIGTERM')
  console.error(err)
  process.exit(1)
})