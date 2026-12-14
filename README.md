# nuxt-box

Nuxt 4 + SQLite + Drizzle 任务库（从 `dolphins-web/task-library` 迁出）。站点路径仍为 **`/task-library/`**，镜像与仓库名改为 **nuxt-box**。

## 三套构建目标

| 目标 | 命令 | 镜像 |
| --- | --- | --- |
| **Node SQLite（生产）** | `npm run build:node` + `Dockerfile.node` | `alanwoods/nuxt-box-node:latest` |
| **Worker D1** | `npm run build:cloudflare-d1` + `wrangler deploy`（本地仅迁移/构建） | 见 `wrangler.toml.example` |
| **Worker SQLite** | `Dockerfile.worker-sqlite` | `alanwoods/nuxt-box-worker-sqlite:latest` |

## 鉴权

- 应用内**没有单独的 Bot Token**。写接口 `POST/PATCH/DELETE /api/tasks` 与读接口一样，身份由站点 **Gin/Quarkus 网关** 下发（`Authorization` 头或 Cookie）。
- 生产由 nginx `auth_request` 保护整段 `/task-library/`；勿再单独放开 `/task-library/api/bot/`（公网仍对该路径返回 404）。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `SQLITE_PATH` | Node 运行时 DB 路径（生产 `/data/tasks.db`） |
| `NUXT_APP_BASE_URL` | 子路径，默认 `/task-library/` |
| `PORT` / `HOST` | Node 监听；镜像默认 `3000` / `0.0.0.0`，Cloud Run 提供的 `PORT` 会覆盖默认端口。 |

## Cloud Run through the site gateway

Cloud Run automatically enables gateway verification when `K_SERVICE` is set. For a local or other hosted instance, set `NUXT_BOX_GATEWAY_AUTH_MODE=required` to enable the same fail-closed behavior. Do not set that mode to anything else. Missing or invalid verification configuration returns `503`; it never falls back to trusting forwarded identity headers.

Configure these environment variables on the Cloud Run service:

| Variable | Meaning |
| --- | --- |
| `NUXT_BOX_GATEWAY_ISSUER` | Exact expected JWT issuer (`iss`). |
| `NUXT_BOX_GATEWAY_AUDIENCE` | Exact expected string audience (`aud`). |
| `NUXT_BOX_GATEWAY_PUBLIC_KEY_PEM` | Ed25519 SPKI public-key PEM only; multiline PEM or PEM with literal `\n` newlines. |
| `NUXT_APP_BASE_URL` | Use `/apps/nuxt-box/` so generated page and asset paths match the site gateway prefix. The non-Cloud Run default remains `/task-library/`. |

The app accepts one `X-Gateway-Authorization: Bearer <compact-JWT>` header. The JWT must use EdDSA and contain exactly `iss`, `aud`, `sub`, `iat`, `exp`, `method`, and `path`. `path` is matched byte-for-byte against the incoming Node request pathname, including `/apps/nuxt-box/` (or the configured legacy base path) and excluding the query string. The token lifetime may not exceed 60 seconds; the verifier allows five seconds of clock skew. Subjects are restricted to `appuser:<positive-id>`, `guest:<at-least-22-character-base64url-random-id>`, or the signed literal `anonymous`.

Before verification, the middleware removes `USERINFO`, forwarded-user/email, guest, app-id, and related identity headers. It only exposes the verified subject as `event.context.gatewayIdentity`; the existing site `Authorization` header is left intact for authenticated scripts. A verified token is accepted once per running instance. The in-memory replay cache is bounded and does not survive restarts or coordinate separate Cloud Run instances; global replay prevention would require a shared nonce store. Duplicate gateway authorization headers are rejected.

Without a gateway token, safe GET/HEAD pages and static assets redirect to the fixed site entry `https://www.xianneng.top/apps/nuxt-box/`; only the root, task detail, Nuxt assets, favicon, and robots paths can be carried across. Queries are dropped. Requests already arriving on the canonical site host, APIs, writes, malformed tokens, and unknown paths are rejected instead of redirected. This prevents a redirect loop if the authenticated site gateway fails to attach a token.

The Node image already binds `0.0.0.0` and uses `PORT`; Cloud Run injects its listening port. SQLite `/data/tasks.db` remains local to the container instance and is not a durable multi-instance Cloud Run database. D1 continues to require the Cloudflare Workers runtime binding and is not a Cloud Run adapter. A persistent database choice and adapter are still required before using Cloud Run for production data.

## API（相对 `NUXT_APP_BASE_URL`）

- `GET /api/tasks?status=active|done|all|…`
- `GET /api/tasks/:id`
- `POST /api/tasks` · `PATCH /api/tasks/:id` · `DELETE /api/tasks/:id`（页面与管理脚本均走此路径）

## 本地开发与测试

```bash
npm ci
npm run build:node
npm run test:api
npm run test:worker-sqlite   # 需 Docker
```

## 镜像构建（Cursor / CI）

```bash
docker build -f Dockerfile.node -t alanwoods/nuxt-box-node:latest -t alanwoods/nuxt-box:latest .
docker build -f Dockerfile.worker-sqlite -t alanwoods/nuxt-box-worker-sqlite:latest .
```

运维替换说明见 [`deploy/OPS-MIGRATION.md`](deploy/OPS-MIGRATION.md)。
