# nuxt-box 外部网关接入与后端核查报告

> 本文件基于当前仓库源码核查生成，所有密码与密钥均已脱敏，可直接用于外部反向代理网关对接与 Cloud Run 部署配置。

---

## 一、环境变量清单（核心 6 项，均仅限服务端）

| 变量名 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `NUXT_APP_BASE_URL` | 否 | `/` | 应用访问基础路径，兼容 `/` 与 `/apps/nuxt-box/`（构建期与运行期需保持一致） |
| `DATABASE_URL` | 生产必填 | 无 | PostgreSQL 连接串（支持 `?sslmode=require` 与 Cloud SQL Unix Socket `?host=/cloudsql/...`） |
| `APP_ENTRY_URL` | 生产必填 | 无 | 外部网站应用入口地址；未获有效网关授权的页面访问返回 `HTTP 302` 跳转至此 |
| `GATEWAY_JWT_SECRET` | 生产必填* | 无 | 外部网关 JWT 对称验签密钥（**原样 UTF-8 字符串**） |
| `GATEWAY_JWT_ISSUER` | 生产必填 | 无 | 允许的 JWT 签发方 `iss` |
| `GATEWAY_JWT_AUDIENCE` | 生产必填 | 无 | 目标应用标识 `aud`（建议 `nuxt-box`） |

> \* 如网关改用非对称签名（`RS256` / `ES256` / `EdDSA`），可配置可选环境变量 `GATEWAY_JWT_PUBLIC_KEY`（SPKI PEM 公钥，支持 `\n` 转义）替代 `GATEWAY_JWT_SECRET`。其他高级参数（`GATEWAY_JWT_ALGORITHMS`、`GATEWAY_JWT_CLOCK_TOLERANCE_SEC`、`DATABASE_SSL`、`DATABASE_POOL_MAX` 等）均有安全默认值，通常无需配置。

---

## 二、JWT 与 `X-Gateway-Authorization` 校验细节

### 1. 请求头格式
- 请求头名称：`X-Gateway-Authorization`
- **是否要求 `Bearer` 前缀**：**不强制要求，兼容两种格式**（推荐使用标准 `Bearer <JWT>`）。
  - 优先匹配 `^Bearer\s+(.+)$`（大小写不敏感）。
  - 若省略 `Bearer ` 前缀，也允许直接传递标准三段式紧凑 JWS（`<header>.<payload>.<signature>`）。

### 2. 签名算法（`HS256` vs `EdDSA`）
- **两种均支持**，默认白名单随密钥类型自动确定：
  - 仅配置 `GATEWAY_JWT_SECRET`：默认仅允许 **`HS256`**。
  - 配置 `GATEWAY_JWT_PUBLIC_KEY`：默认允许 **`RS256`、`ES256`、`EdDSA`**。
  - 可选通过 `GATEWAY_JWT_ALGORITHMS`（逗号分隔）指定白名单，可选范围：`HS256`、`HS384`、`HS512`、`RS256`、`RS384`、`RS512`、`ES256`、`ES384`、`ES512`、`EdDSA`；**严禁 `none`**。

### 3. `GATEWAY_JWT_SECRET` 接收格式
- **`GATEWAY_JWT_SECRET` 接收原样 UTF-8 字符串**（内部直接执行 `new TextEncoder().encode(settings.jwtSecret)`，**不做 Base64 解码，也不解析 PEM**）。
- **PEM 公钥**（SPKI 格式）仅通过 `GATEWAY_JWT_PUBLIC_KEY` 传入，内部经 `jose.importSPKI` 导入。

### 4. 实际校验字段、`sub` 格式与最长有效期

| 字段 | 是否校验 | 当前源码行为 |
| --- | --- | --- |
| `iss` | **必填且强校验** | 必须存在且精确等于 `GATEWAY_JWT_ISSUER` |
| `aud` | **必填且强校验** | 必须存在且包含 `GATEWAY_JWT_AUDIENCE` |
| `exp` | **必填且强校验** | 必须为数字时间戳且未过期（默认容差 `30s`，`GATEWAY_JWT_CLOCK_TOLERANCE_SEC` 可配 `0–300s`） |
| `nbf` | 可选校验 | 若令牌包含 `nbf`，`jose.jwtVerify` 自动校验已生效 |
| `scope` / `scopes` / `scp` | **必填且强校验** | 三者至少存在一个非空权限范围；支持精确匹配、`tasks:*`、`nuxt-box:*`、`*` |
| `sub` | **不强制、不限格式** | 若为字符串则透传至 `event.context.gatewayAuth.sub`，无特定格式限制 |
| `iat` | **不强制、不校验** | 若为数字则仅透传至 `event.context.gatewayAuth.iat` |
| `method`、`path` | **不校验 JWT 内字段** | 不读取 JWT payload 中的 `method`/`path`；由中间件使用真实 HTTP `method` 与去掉 `baseURL` 后的 `path` 匹配权限清单检查所需 `scope` |
| **令牌最长有效期** | **未设硬上限** | 源码未校验 `exp - iat` 上限，只要 `exp` 未过期即放行（建议由网关侧控制在 1–10 分钟内） |

### 5. 未授权与越权响应行为
- 未授权页面访问（`/`、`/tasks/:id`）：返回 **`HTTP 302`**，`Location: <APP_ENTRY_URL>`，`Cache-Control: no-store`。
- 未授权 API 请求（`/api/*`，含未声明路径）：返回 **`HTTP 401`** JSON，**不跳转**。
- 有效 JWT 但缺少所需 scope：API 返回 **`HTTP 403`** JSON；页面缺少基础访问权限（`nuxt-box:access` 或 `tasks:read`）返回 **`HTTP 302`** 至 `APP_ENTRY_URL`。

---

## 三、API 权限清单（相对 `NUXT_APP_BASE_URL`）

| 方法 | 路径 | 权限类型 | 所需 Scope | 资源类型 / 资源 ID 位置 | 网关归属检查 | 响应数据结构 |
| --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/health` | `public` | 无 | 无 | 无需检查 | `{ ok, service, baseURL, database }` |
| `GET` | `/api/tasks` | `private` | `tasks:read` | `task` / `response.tasks[].id` | `collection-filter` | `{ tasks: Task[] }` |
| `POST` | `/api/tasks` | `private` | `tasks:write` | `task` / `response.task.id` | `create-bind` | `{ task: Task, updates: TaskUpdate[] }` |
| `GET` | `/api/tasks/:id` | `private` | `tasks:read` | `task` / `path.id \| response.task.id` | `resource-id` | `{ task: Task, updates: TaskUpdate[] }` |
| `PATCH` | `/api/tasks/:id` | `private` | `tasks:write` | `task` / `path.id \| response.task.id` | `resource-id` | `{ task: Task, updates: TaskUpdate[] }` |
| `DELETE` | `/api/tasks/:id` | `private` | `tasks:write` | `task` / `path.id \| response.id` | `resource-id` | `{ ok: true, id }` |

- `Task`：`{ id, title, description, tags: string[], status, priority, createdAt, updatedAt }`
- `TaskUpdate`：`{ id, taskId, status, message, createdAt }`
- 未在清单中声明的 `/api/*` 接口默认受保护（需有效 JWT 且具备 `nuxt-box:admin` 权限，未授权返回 `401`）。

---

## 四、数据库驱动、库名 / Schema 与自动迁移

1. **驱动**
   - 配置 `DATABASE_URL` 时：使用 **`pg`**（`node-postgres` `Pool`）+ **`drizzle-orm/node-postgres`**。
   - 非生产开发/测试且未配置 `DATABASE_URL` 时：使用本地隔离测试库 **`@electric-sql/pglite`** + **`drizzle-orm/pglite`**；`NODE_ENV=production` 缺失 `DATABASE_URL` 时直接返回 `503`，绝不回退。
2. **库名与 Schema**
   - **库名**：运行时不硬编码，由 `DATABASE_URL` 路径段决定（如 `postgresql://<user>:<password>@<host>:5432/<dbname>`）；仅 `drizzle.config.ts` 本地 CLI 兜底示例库名为 `nuxt_box`。
   - **Schema**：固定使用 PostgreSQL 默认的 **`public`** schema，包含：
     - `public.tasks`
     - `public.task_updates`（外键级联删除指向 `public.tasks.id`）
     - `public._app_schema_migrations`（迁移记录表）
3. **启动自动迁移**
   - **会**。Nitro 启动插件 `server/plugins/db-init.ts` 在服务启动时调用 `getPostgresHandle()` -> `runSafePostgresMigrations()`，内部加事务与 `pg_advisory_xact_lock(728194623)` 避免多实例并发竞态。
   - **安全策略**：自动执行安全增量 DDL（`CREATE TABLE`、`ADD COLUMN`（可空或含 `DEFAULT`）、`CREATE INDEX`）；`DROP TABLE`、`DROP COLUMN`、`ALTER COLUMN ... TYPE`、无默认值的 `NOT NULL` 新列会被自动拦截并记录告警，需通过 `CONFIRM_DANGEROUS_MIGRATIONS=true npm run db:migrate -- --confirm-dangerous` 显式人工确认。

---

## 五、Cloud Run 服务 URL

当前 AI Studio 环境分配的 Cloud Run 服务地址：

- **开发预览 URL**：`https://ais-dev-phfrdiqqn46sbv5kjmycjl-781773039196.us-east1.run.app`
- **共享 / 预发 URL**：`https://ais-pre-phfrdiqqn46sbv5kjmycjl-781773039196.us-east1.run.app`

> 若后续通过 Publish 或自有 GCP 项目部署为独立生产 Cloud Run 服务，生产入口地址以实际部署后 Cloud Run 控制台分配的 URL 为准。

---

## 六、关键源码节选（已脱敏）

### 1. 算法白名单与密钥配置（`server/utils/config.ts`）
```ts
const DEFAULT_HMAC_ALGS = ['HS256']
const DEFAULT_ASYMMETRIC_ALGS = ['RS256', 'ES256', 'EdDSA']
const ALLOWED_JWT_ALGS = new Set([
  'HS256', 'HS384', 'HS512',
  'RS256', 'RS384', 'RS512',
  'ES256', 'ES384', 'ES512',
  'EdDSA',
])

export function getGatewayAuthSettings(env: Record<string, string | undefined> = process.env) {
  const isProd = env.NODE_ENV === 'production'
  const jwtSecret = env.GATEWAY_JWT_SECRET?.trim() || undefined
  const jwtPublicKeyRaw = env.GATEWAY_JWT_PUBLIC_KEY?.trim() || undefined
  const jwtPublicKey = jwtPublicKeyRaw ? jwtPublicKeyRaw.replace(/\\n/g, '\n') : undefined
  const jwtIssuer = env.GATEWAY_JWT_ISSUER?.trim() || undefined
  const jwtAudience = env.GATEWAY_JWT_AUDIENCE?.trim() || undefined
  const jwtAlgorithms = parseAllowedAlgorithms(env.GATEWAY_JWT_ALGORITHMS, Boolean(jwtPublicKey))

  const parsedTolerance = Number.parseInt(env.GATEWAY_JWT_CLOCK_TOLERANCE_SEC || '30', 10)
  const clockToleranceSec = Number.isFinite(parsedTolerance) && parsedTolerance >= 0 && parsedTolerance <= 300
    ? parsedTolerance
    : 30

  const strictInDev = env.GATEWAY_AUTH_STRICT === 'true'
  const explicitDevBypassDisabled = env.DEV_PREVIEW_AUTH === 'false'
  const hasRealJwtConfig = Boolean(jwtSecret || jwtPublicKey)
  const devPreviewAuthEnabled = !isProd && !strictInDev && !explicitDevBypassDisabled && !hasRealJwtConfig

  return {
    jwtSecret,
    jwtPublicKey,
    jwtIssuer,
    jwtAudience,
    jwtAlgorithms,
    clockToleranceSec,
    strictInDev,
    devPreviewAuthEnabled,
  }
}
```

### 2. 请求头解析、密钥导入与 JWT 验签（`server/utils/gateway-auth.ts`）
```ts
export const GATEWAY_AUTH_HEADER = 'x-gateway-authorization'

export function extractGatewayToken(headerValue?: string | string[] | null): string | null {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue
  if (!raw || typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed) return null
  const bearerMatch = trimmed.match(/^Bearer\s+(.+)$/i)
  if (bearerMatch) {
    const token = bearerMatch[1].trim()
    return token.length > 0 ? token : null
  }
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(trimmed)) {
    return trimmed
  }
  return null
}

async function resolveVerificationKey(settings: GatewayAuthRuntimeSettings, algHint?: string) {
  if (settings.jwtPublicKey) {
    return importSPKI(settings.jwtPublicKey, algHint || settings.jwtAlgorithms[0] || 'RS256')
  }
  if (settings.jwtSecret) {
    return new TextEncoder().encode(settings.jwtSecret)
  }
  throw new Error('Gateway JWT verification key is not configured')
}

const verified = await jwtVerify(token, key, {
  issuer: settings.jwtIssuer,
  audience: settings.jwtAudience,
  algorithms: settings.jwtAlgorithms,
  clockTolerance: settings.clockToleranceSec,
  requiredClaims: ['exp', 'iss', 'aud'],
})
const payload = verified.payload

if (typeof payload.exp !== 'number') {
  throw new GatewayAuthError('MISSING_EXP_CLAIM', 'Gateway JWT must contain exp claim', 401)
}
const scopes = parseScopesFromPayload(payload)
if (scopes.length === 0) {
  throw new GatewayAuthError('MISSING_SCOPE_CLAIM', 'Gateway JWT must contain authorization scope', 401)
}
```

### 3. Nitro 统一鉴权中间件（`server/middleware/01.gateway-auth.ts`）
```ts
export default defineEventHandler(async (event) => {
  const url = getRequestURL(event)
  const decision = await evaluateGatewayRequest({
    method: event.method || 'GET',
    pathname: url.pathname,
    baseUrl: getAppBaseUrl(),
    headerValue: getHeader(event, GATEWAY_AUTH_HEADER),
    appEntryUrl: getAppEntryUrl(),
  })

  if (decision.action === 'allow') {
    if (decision.auth) event.context.gatewayAuth = decision.auth
    if (decision.permission !== undefined) event.context.apiPermission = decision.permission
    return
  }

  setResponseHeader(event, 'Cache-Control', 'no-store')
  if (decision.action === 'redirect') {
    return sendRedirect(event, decision.location, decision.statusCode)
  }

  throw createError({
    statusCode: decision.statusCode,
    statusMessage: decision.message,
    data: { code: decision.code },
  })
})
```

### 4. PostgreSQL 驱动与启动自动迁移（`server/database/drivers/db-postgres.ts`、`server/plugins/db-init.ts`）
```ts
// server/database/drivers/db-postgres.ts
const databaseUrl = getDatabaseUrl() // 来自 process.env.DATABASE_URL（如 postgresql://<user>:<password>@<host>:5432/<dbname>）

if (databaseUrl) {
  const ssl = getDatabaseSslConfig(databaseUrl)
  const pool = new Pool({
    connectionString: databaseUrl,
    ssl,
    max: Number.parseInt(process.env.DATABASE_POOL_MAX || '10', 10) || 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  })

  await runSafePostgresMigrations(executor, {
    failOnDangerous: process.env.MIGRATION_STRICT_FAIL_ON_DANGEROUS === 'true',
  })

  const db = drizzlePg(pool, { schema })
  return { mode: 'postgres', db, executor, close: async () => { await pool.end() } }
}
```

```ts
// server/plugins/db-init.ts
export default defineNitroPlugin((nitroApp) => {
  void getPostgresHandle().catch((err) => {
    console.error('[db] Initial database connection / auto-migration failed:', err instanceof Error ? err.message : err)
  })
  nitroApp.hooks.hook('close', async () => {
    await closePostgresHandle()
  })
})
```
