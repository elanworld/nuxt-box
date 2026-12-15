# nuxt-box 外部网关接入与部署规范

本服务采用 **Nuxt 4 + Vue 3 + Nitro (Node.js) + Drizzle ORM + PostgreSQL** 架构，面向外部反向代理网关及 Google Cloud Run / AI Studio 预览环境运行。应用内不建用户表、不提供登录注册、不在业务表区分正式用户与游客，身份认证与个人数据归属检查均由外部网关完成。

---

## 1. 环境变量清单（全部仅限服务端）

### 1.1 核心配置（已写入 `.env.example`，日常部署只需填这 6 个）

| 变量名 | 必填 | 默认值 | 说明 |
| --- | --- | --- | --- |
| `NUXT_APP_BASE_URL` | 否 | `/` | 应用访问基础路径，兼容 `/` 与 `/apps/nuxt-box/`（构建期与运行期需一致）。 |
| `DATABASE_URL` | 生产必填 | 无 | PostgreSQL 连接串（1 个变量搞定连接与 SSL，如 `?sslmode=require` 或 Cloud SQL Unix Socket `?host=/cloudsql/...`）；开发预览留空时自动使用本地隔离测试库。 |
| `APP_ENTRY_URL` | 生产必填 | 无 | 外部网站的应用入口地址；未获有效网关授权的页面请求将返回 `HTTP 302` 跳转至该地址。 |
| `GATEWAY_JWT_SECRET` | 生产必填 | 无 | 外部网关 JWT 对称验签密钥（若网关使用非对称公钥，可改配下方可选变量 `GATEWAY_JWT_PUBLIC_KEY`）。 |
| `GATEWAY_JWT_ISSUER` | 生产必填 | 无 | 允许的 JWT 签发方 `iss`。 |
| `GATEWAY_JWT_AUDIENCE` | 生产必填 | 无 | 目标应用标识 `aud`（建议 `nuxt-box`）。 |

### 1.2 高级可选参数（均有自动默认值，通常无需配置）

- `GATEWAY_JWT_PUBLIC_KEY`：非对称公钥 PEM（替代 `GATEWAY_JWT_SECRET`，用于 `RS256`/`ES256`/`EdDSA`）
- `GATEWAY_JWT_ALGORITHMS`：允许的 JWT 算法白名单（默认按密钥类型自动限定为 `HS256` 或 `RS256,ES256,EdDSA`）
- `GATEWAY_JWT_CLOCK_TOLERANCE_SEC`：时钟偏移容差秒数（默认 `30`）
- `DATABASE_SSL` / `DATABASE_POOL_MAX`：SSL 覆盖（默认按 `DATABASE_URL` 自动判断）与连接池上限（默认 `10`）
- `MIGRATION_STRICT_FAIL_ON_DANGEROUS` / `CONFIRM_DANGEROUS_MIGRATIONS`：危险迁移策略控制（默认自动拦截危险 DDL 并记录告警）
- `DEV_PREVIEW_AUTH` / `GATEWAY_AUTH_STRICT` / `DEV_TEST_DATABASE_DIR`：仅开发环境生效，生产环境恒定忽略

---

## 2. JWT 对接协议

### 2.1 请求头传递
- 请求头名称：`X-Gateway-Authorization`
- 标准格式：`X-Gateway-Authorization: Bearer <JWT>`（亦兼容直接传紧凑格式 `<JWT>`）

### 2.2 必需 Claims
```json
{
  "iss": "https://gateway.example.com",
  "aud": "nuxt-box",
  "sub": "gateway-principal-id",
  "scope": "nuxt-box:access tasks:read tasks:write",
  "iat": 1765630000,
  "exp": 1765630600
}
```
- **签名算法**：须命中 `GATEWAY_JWT_ALGORITHMS` 白名单（支持 `HS256/384/512`、`RS256/384/512`、`ES256/384/512`、`EdDSA`，绝不接受 `none`）。
- **有效期**：必须包含 `exp`；若包含 `nbf` 则必须已生效。
- **签发方与受众**：`iss` 精确匹配 `GATEWAY_JWT_ISSUER`，`aud` 包含 `GATEWAY_JWT_AUDIENCE`。
- **授权范围（Scope）**：读取 `scope`（空格分隔字符串）、`scopes` 或 `scp`（数组或字符串），支持精确匹配、前缀通配（`tasks:*`、`nuxt-box:*`）及 `*`：
  - 页面访问（`/`、`/tasks/:id`）：需具备 `nuxt-box:access` 或 `tasks:read`
  - 读任务 API：需具备 `tasks:read`
  - 写任务 API：需具备 `tasks:write`

### 2.3 未授权与越权响应行为
| 请求类型 | 场景 | HTTP 状态码 | 行为 |
| --- | --- | --- | --- |
| 页面请求（`/`, `/tasks/:id`） | 缺失/无效/过期 JWT 或缺少页面访问 scope | `302 Found` | `Location: <APP_ENTRY_URL>`，`Cache-Control: no-store` |
| 受保护 API（`/api/*`） | 缺失/无效/过期 JWT | `401 Unauthorized` | 返回 JSON 错误，**绝不 302 跳转** |
| 受保护 API（`/api/*`） | JWT 有效但缺少接口所需 scope | `403 Forbidden` | 返回 JSON 错误，**绝不 302 跳转** |
| 未声明 API（`/api/*`） | 未在清单中声明的任何路径/方法 | 默认受保护 | 需有效 JWT 及 `nuxt-box:admin` 权限，未授权返回 `401` |

---

## 3. 统一 API 权限清单

代码单一事实来源：`server/utils/api-permissions.ts`；机读清单：`docs/api-permissions.json`。  
以下路径均相对于 `NUXT_APP_BASE_URL`（如根路径 `/` 或子路径 `/apps/nuxt-box/`）。

| 方法 | 路径 | 权限类型 | 所需 Scope | 资源类型与资源 ID 位置 | 网关归属检查方式 | 响应数据结构 |
| --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/health` | `public` | 无 | 无 | 无需检查 | `{ ok, service, baseURL, database }` |
| `GET` | `/api/tasks` | `private` | `tasks:read` | `task` / `response.tasks[].id` | `collection-filter`（按归属过滤列表） | `{ tasks: Task[] }` |
| `POST` | `/api/tasks` | `private` | `tasks:write` | `task` / `response.task.id` | `create-bind`（响应后绑定归属） | `{ task: Task, updates: TaskUpdate[] }` |
| `GET` | `/api/tasks/:id` | `private` | `tasks:read` | `task` / `path.id` \| `response.task.id` | `resource-id`（放行前校验归属） | `{ task: Task, updates: TaskUpdate[] }` |
| `PATCH` | `/api/tasks/:id` | `private` | `tasks:write` | `task` / `path.id` \| `response.task.id` | `resource-id`（放行前校验归属） | `{ task: Task, updates: TaskUpdate[] }` |
| `DELETE` | `/api/tasks/:id` | `private` | `tasks:write` | `task` / `path.id` \| `response.id` | `resource-id`（放行前校验归属） | `{ ok: true, id }` |

**Task 对象结构**：`{ id, title, description, tags: string[], status, priority, createdAt, updatedAt }`  
**TaskUpdate 对象结构**：`{ id, taskId, status, message, createdAt }`

> 新增接口规范：所有后续新增 API 必须在 `server/utils/api-permissions.ts` 与 `docs/api-permissions.json` 中显式声明 `private` / `shared` / `public`。未声明接口默认受保护。

---

## 4. 数据库与安全自动迁移机制

- **ORM 与方言**：Drizzle ORM + PostgreSQL（`server/database/schema.ts`、`drizzle.config.ts`）。
- **生成迁移 SQL**：修改 Schema 后运行 `npm run db:generate`，由 `drizzle-kit` 自动在 `drizzle/` 生成 PostgreSQL 迁移 SQL。
- **部署时自动安全迁移**：服务启动时通过 `pg_advisory_xact_lock` 加锁执行 `runSafePostgresMigrations()`：
  - **自动执行（安全操作）**：`CREATE TABLE IF NOT EXISTS`、`ALTER TABLE ... ADD COLUMN IF NOT EXISTS`（可空或带 `DEFAULT`）、`CREATE INDEX IF NOT EXISTS`。
  - **自动拦截（危险操作）**：`DROP TABLE`、`DROP COLUMN`、`ALTER COLUMN ... TYPE`、`TRUNCATE`、`RENAME`、无默认值的 `ADD COLUMN ... NOT NULL` 等均**不会自动执行**，仅记录告警。
- **危险变更人工确认流程**：
  1. 预演检查：`npm run db:migrate:dry-run`
  2. 确认执行：`CONFIRM_DANGEROUS_MIGRATIONS=true npm run db:migrate -- --confirm-dangerous`
