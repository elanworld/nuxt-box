# nuxt-box

Nuxt 4 + Vue 3 + Nitro + Drizzle ORM + PostgreSQL 任务库与专注节律服务。

## 运行与部署要点

- **技术栈**：Nuxt 4 / Vue 3 / Nitro (`node-server`) / Node.js 22 / Drizzle ORM / PostgreSQL。
- **路径兼容**：通过 `NUXT_APP_BASE_URL` 配置基础路径，兼容根路径 `/` 与子路径 `/apps/nuxt-box/`。
- **数据库**：生产环境通过 `DATABASE_URL` 连接 PostgreSQL，启动时自动执行安全的新增表/新增字段/新增索引迁移，自动拦截删表、删字段及危险类型变更；开发预览在未配置 `DATABASE_URL` 时自动使用独立本地测试 PostgreSQL（PGlite）。
- **网关鉴权**：通过 Nitro 统一鉴权中间件读取 `X-Gateway-Authorization` JWT，校验签名、有效期、`iss`、`aud` 与 `scope`；未授权页面请求返回 `302` 跳转至 `APP_ENTRY_URL`，未授权 API 返回 `401`。

完整环境变量清单、JWT 对接协议、API 权限清单与安全迁移流程见：
- [`docs/GATEWAY-INTEGRATION.md`](docs/GATEWAY-INTEGRATION.md)
- [`docs/api-permissions.json`](docs/api-permissions.json)

## 常用命令

```bash
npm run dev                  # 开发预览（0.0.0.0:3000）
npm run build:node           # 构建生产 Nitro node-server 产物
npm run start                # 启动生产服务（监听 PORT，默认 3000 / 容器 8080）
npm run db:generate          # 根据 server/database/schema.ts 生成 PostgreSQL 迁移 SQL
npm run db:migrate:dry-run   # 预演数据库迁移计划（区分安全/危险变更）
npm run db:migrate           # 执行安全迁移（拦截危险变更）
npm run test:unit            # 运行鉴权、权限清单与安全迁移单元测试
npm run test:api             # 运行构建后端 API + 网关鉴权冒烟测试
```