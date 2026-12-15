import { normalizeBaseUrl } from './config'

export type ApiPermissionLevel = 'private' | 'shared' | 'public'

export type OwnershipCheckMode = 'resource-id' | 'collection-filter' | 'create-bind' | 'none'

export interface ApiPermissionEntry {
  id: string
  method: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  permission: ApiPermissionLevel
  requiredScopes: string[]
  description: string
  resourceType?: string
  resourceIdLocation?: string
  ownershipCheckMode: OwnershipCheckMode
  responseSchema: Record<string, unknown>
}

export const DEFAULT_UNDECLARED_API_SCOPES = ['nuxt-box:admin']

export const PAGE_ACCESS_ALLOWED_SCOPES = ['nuxt-box:access', 'tasks:read']

export const API_PERMISSION_MANIFEST: readonly ApiPermissionEntry[] = [
  {
    id: 'health.check',
    method: 'GET',
    path: '/api/health',
    permission: 'public',
    requiredScopes: [],
    description: '服务健康检查接口（供 Cloud Run 与外部网关探活使用，不返回业务数据）',
    ownershipCheckMode: 'none',
    responseSchema: {
      ok: 'boolean',
      service: 'string',
      baseURL: 'string',
      database: '"ok" | "error"',
    },
  },
  {
    id: 'tasks.list',
    method: 'GET',
    path: '/api/tasks',
    permission: 'private',
    requiredScopes: ['tasks:read'],
    description: '查询任务列表（支持 status=active|done|all|todo|doing|paused|cancelled 与 tag 筛选）',
    resourceType: 'task',
    resourceIdLocation: 'response.tasks[].id',
    ownershipCheckMode: 'collection-filter',
    responseSchema: {
      tasks: [
        {
          id: 'string (资源ID)',
          title: 'string',
          description: 'string | null',
          tags: 'string[]',
          status: '"todo" | "doing" | "paused" | "done" | "cancelled"',
          priority: '"low" | "medium" | "high"',
          createdAt: 'ISO-8601 string',
          updatedAt: 'ISO-8601 string',
        },
      ],
    },
  },
  {
    id: 'tasks.create',
    method: 'POST',
    path: '/api/tasks',
    permission: 'private',
    requiredScopes: ['tasks:write'],
    description: '创建新任务并自动记录首条进展历史',
    resourceType: 'task',
    resourceIdLocation: 'response.task.id',
    ownershipCheckMode: 'create-bind',
    responseSchema: {
      task: {
        id: 'string (新建资源ID，供外部网关绑定归属)',
        title: 'string',
        description: 'string | null',
        tags: 'string[]',
        status: '"todo" | "doing" | "paused" | "done" | "cancelled"',
        priority: '"low" | "medium" | "high"',
        createdAt: 'ISO-8601 string',
        updatedAt: 'ISO-8601 string',
      },
      updates: [
        {
          id: 'string',
          taskId: 'string',
          status: 'string | null',
          message: 'string',
          createdAt: 'ISO-8601 string',
        },
      ],
    },
  },
  {
    id: 'tasks.detail',
    method: 'GET',
    path: '/api/tasks/:id',
    permission: 'private',
    requiredScopes: ['tasks:read'],
    description: '获取单个任务详情及其全部进展历史',
    resourceType: 'task',
    resourceIdLocation: 'path.id | response.task.id',
    ownershipCheckMode: 'resource-id',
    responseSchema: {
      task: {
        id: 'string (资源ID)',
        title: 'string',
        description: 'string | null',
        tags: 'string[]',
        status: '"todo" | "doing" | "paused" | "done" | "cancelled"',
        priority: '"low" | "medium" | "high"',
        createdAt: 'ISO-8601 string',
        updatedAt: 'ISO-8601 string',
      },
      updates: [
        {
          id: 'string',
          taskId: 'string',
          status: 'string | null',
          message: 'string',
          createdAt: 'ISO-8601 string',
        },
      ],
    },
  },
  {
    id: 'tasks.update',
    method: 'PATCH',
    path: '/api/tasks/:id',
    permission: 'private',
    requiredScopes: ['tasks:write'],
    description: '更新任务字段或状态并追加进展历史记录',
    resourceType: 'task',
    resourceIdLocation: 'path.id | response.task.id',
    ownershipCheckMode: 'resource-id',
    responseSchema: {
      task: {
        id: 'string (资源ID)',
        title: 'string',
        description: 'string | null',
        tags: 'string[]',
        status: '"todo" | "doing" | "paused" | "done" | "cancelled"',
        priority: '"low" | "medium" | "high"',
        createdAt: 'ISO-8601 string',
        updatedAt: 'ISO-8601 string',
      },
      updates: [
        {
          id: 'string',
          taskId: 'string',
          status: 'string | null',
          message: 'string',
          createdAt: 'ISO-8601 string',
        },
      ],
    },
  },
  {
    id: 'tasks.delete',
    method: 'DELETE',
    path: '/api/tasks/:id',
    permission: 'private',
    requiredScopes: ['tasks:write'],
    description: '删除指定任务及其级联进展历史',
    resourceType: 'task',
    resourceIdLocation: 'path.id | response.id',
    ownershipCheckMode: 'resource-id',
    responseSchema: {
      ok: 'boolean',
      id: 'string (已删除资源ID)',
    },
  },
] as const

export function stripBaseUrl(rawPathname: string, baseUrl: string): string {
  const pathOnly = rawPathname.split('?')[0] || '/'
  const normalizedBase = normalizeBaseUrl(baseUrl)
  if (normalizedBase === '/') {
    return pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`
  }

  const baseNoTrailing = normalizedBase.slice(0, -1)
  if (pathOnly === baseNoTrailing || pathOnly === normalizedBase) {
    return '/'
  }
  if (pathOnly.startsWith(normalizedBase)) {
    return `/${pathOnly.slice(normalizedBase.length)}`
  }
  return pathOnly.startsWith('/') ? pathOnly : `/${pathOnly}`
}

export function isApiRequestPath(appRelativePath: string): boolean {
  return appRelativePath === '/api' || appRelativePath.startsWith('/api/')
}

export function isStaticAssetPath(appRelativePath: string): boolean {
  if (appRelativePath.startsWith('/_nuxt/')) return true
  if (appRelativePath === '/favicon.ico' || appRelativePath === '/robots.txt') return true
  if (appRelativePath.startsWith('/__nuxt_vite_node__/')) return true
  return false
}

function matchPathPattern(pattern: string, pathname: string): boolean {
  const cleanPath = pathname.length > 1 && pathname.endsWith('/') ? pathname.slice(0, -1) : pathname
  const patternParts = pattern.split('/').filter(Boolean)
  const pathParts = cleanPath.split('/').filter(Boolean)
  if (patternParts.length !== pathParts.length) {
    return false
  }
  for (let i = 0; i < patternParts.length; i++) {
    const expected = patternParts[i]
    const actual = pathParts[i]
    if (expected.startsWith(':')) {
      if (!actual) return false
      continue
    }
    if (expected !== actual) {
      return false
    }
  }
  return true
}

export function matchApiPermission(method: string, appRelativePath: string): ApiPermissionEntry | null {
  const upperMethod = method.toUpperCase()
  for (const entry of API_PERMISSION_MANIFEST) {
    if (entry.method === upperMethod && matchPathPattern(entry.path, appRelativePath)) {
      return entry
    }
  }
  return null
}
