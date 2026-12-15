import test from 'node:test'
import assert from 'node:assert/strict'
import {
  API_PERMISSION_MANIFEST,
  isApiRequestPath,
  isStaticAssetPath,
  matchApiPermission,
  stripBaseUrl,
} from './api-permissions'

test('stripBaseUrl handles root / and subpath /apps/nuxt-box/ consistently', () => {
  assert.equal(stripBaseUrl('/', '/'), '/')
  assert.equal(stripBaseUrl('/api/tasks', '/'), '/api/tasks')
  assert.equal(stripBaseUrl('/apps/nuxt-box', '/apps/nuxt-box/'), '/')
  assert.equal(stripBaseUrl('/apps/nuxt-box/', '/apps/nuxt-box/'), '/')
  assert.equal(stripBaseUrl('/apps/nuxt-box/tasks/abc', '/apps/nuxt-box/'), '/tasks/abc')
  assert.equal(stripBaseUrl('/apps/nuxt-box/api/tasks/abc?status=all', '/apps/nuxt-box/'), '/api/tasks/abc')
})

test('matchApiPermission classifies all declared endpoints and leaves undeclared endpoints null', () => {
  assert.equal(matchApiPermission('GET', '/api/health')?.permission, 'public')
  assert.equal(matchApiPermission('GET', '/api/tasks')?.permission, 'private')
  assert.equal(matchApiPermission('POST', '/api/tasks')?.permission, 'private')
  assert.equal(matchApiPermission('GET', '/api/tasks/task_123')?.permission, 'private')
  assert.equal(matchApiPermission('PATCH', '/api/tasks/task_123')?.permission, 'private')
  assert.equal(matchApiPermission('DELETE', '/api/tasks/task_123')?.permission, 'private')

  // Undeclared endpoints return null -> default protected by middleware
  assert.equal(matchApiPermission('PUT', '/api/tasks/task_123'), null)
  assert.equal(matchApiPermission('GET', '/api/secret-admin'), null)
})

test('all private endpoints declare resourceType and resourceIdLocation for gateway ownership checks', () => {
  for (const entry of API_PERMISSION_MANIFEST) {
    if (entry.permission === 'private') {
      assert.ok(entry.resourceType, `${entry.id} missing resourceType`)
      assert.ok(entry.resourceIdLocation, `${entry.id} missing resourceIdLocation`)
      assert.ok(entry.requiredScopes.length > 0, `${entry.id} missing requiredScopes`)
    }
  }
})

test('isApiRequestPath and isStaticAssetPath separate API, static, and page routes', () => {
  assert.equal(isApiRequestPath('/api/tasks'), true)
  assert.equal(isApiRequestPath('/tasks/1'), false)
  assert.equal(isStaticAssetPath('/_nuxt/entry.js'), true)
  assert.equal(isStaticAssetPath('/api/tasks'), false)
  assert.equal(isStaticAssetPath('/'), false)
})
