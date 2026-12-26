# nuxt-box

Nuxt 4 + Vue 3 + Nitro + Drizzle ORM + PostgreSQL 任务库与专注节律服务。

## 运行与部署要点

- **技术栈**：Nuxt 4 / Vue 3 / Nitro (`node-server`) / Node.js 22 / Drizzle ORM / PostgreSQL。
- **路径兼容**：通过 `NUXT_APP_BASE_URL` 配置基础路径，兼容根路径 `/` 与子路径 `/apps/nuxt-box/`。
- **数据库**：优先使用 AI Studio 注入的 Cloud SQL 离散环境变量（`SQL_HOST` / `SQL_USER` / `SQL_PASSWORD` / `SQL_DB_NAME`，懒连接以兼容 scale-to-zero）；未配置时回退至 `DATABASE_URL`（同时提供 `DB_PREFER_DATABASE_URL=true` 零改代码一键回退旧库）；本地开发未绑定远端库时回退至隔离 PGlite（`.data/dev-pglite`）。
- **网关鉴权**：通过 Nitro 统一鉴权中间件读取 `X-Gateway-Authorization` JWT，校验签名、有效期、`iss`、`aud` 与 `scope`；未授权页面请求返回 `302` 跳转至 `APP_ENTRY_URL`，未授权 API 返回 `401`。平台绑定的 `firebase-applet-config.json` 仅含 Firebase Web 公开客户端配置，**不替换现有 Gin EdDSA JWT，也不新增登录门槛**。

完整环境变量清单、JWT 对接协议、API 权限清单与安全迁移流程见：
- [`docs/GATEWAY-INTEGRATION.md`](docs/GATEWAY-INTEGRATION.md)
- [`docs/api-permissions.json`](docs/api-permissions.json)

## Cloud SQL（Developer Edition）配置与安全导入说明

- **Schema 单一真源**：`src/db/schema.ts`（`server/database/schema.ts` 重导出），AI Studio 通过 `src/db/drizzle.config.ts`（`SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD`）推送表结构；运行时仅使用读写账号 `SQL_USER`，不在启动期执行探测或 DDL。
- **版本限制注意**：Cloud SQL for PostgreSQL Developer Edition（免费/scale-to-zero）**不支持常规自动备份与 PITR**，也不能通过控制台/`gcloud` 手动新建实例；首次发布前实例内通常仅存在 `cloud_sql_development_database`，`cloud_sql_production_database` 由 AI Studio 发布流程创建。
- **凭据与隐私边界**：严禁向仓库提交 `.env`、数据库密码、私钥或真实生产导出文件（`*.sql`）。

### 受权导入已有 PostgreSQL 数据（保留原 ID、关联与时间戳）

1. **在受权本地/旧库主机导出纯数据 SQL**（切勿提交至 Git）：
   ```bash
   pg_dump "$OLD_DATABASE_URL" \
     --data-only --inserts --column-inserts --no-owner --no-privileges \
     --table=public.tasks --table=public.task_updates \
     > nuxt-box-data.sql
   ```
2. **先核验自身 GCP 权限，再按可用通道导入**（建议先在 `cloud_sql_development_database` 演练，确认表结构已由 Drizzle 建立）：
   - **方式 A（推荐，需 `roles/cloudsql.client` 或控制台权限）— Cloud SQL Auth Proxy + `psql` / Cloud SQL Studio**：
     先用 `gcloud sql instances describe <INSTANCE_NAME> --project=<PROJECT_ID>` 核实实例可访问；若具备连接凭据或 Cloud SQL Studio 权限，通过 Auth Proxy 建立加密隧道后在单事务导入：
     ```bash
     cloud-sql-proxy <PROJECT_ID>:<REGION>:<INSTANCE_NAME> --port=5432
     psql "host=127.0.0.1 port=5432 dbname=<TARGET_DB> user=<DB_USER>" \
       -v ON_ERROR_STOP=1 --single-transaction -f nuxt-box-data.sql
     ```
   - **方式 B（仅当账号具备 `cloudsql.instances.import` 且实例服务账号获授私有 GCS 桶只读权限时）— `gcloud sql import sql`**：
     上传至私有 GCS 桶执行导入，完成后**立即删除桶内临时 `.sql` 文件**。
   - **方式 C（若 Developer Edition/账号无公网/Proxy 或 `gcloud sql import` 权限）— 同项目一次性受权 Cloud Run Job**：
     在同一 GCP 项目下运行临时 Cloud Run Job，挂载同一 Cloud SQL Unix Socket 与既有 `SQL_*` 运行时密文（数据导入仅需 `SQL_USER` 读写权限，无需暴露公网 IP 或向代码库/对话提交数据），执行 `psql --single-transaction` 导入后立即删除该 Job 与临时文件。
3. **切换前强制核验与回滚**：
   - 导入后核对 `SELECT count(*) FROM public.tasks;`、`SELECT count(*) FROM public.task_updates;` 及外键孤儿检查（`LEFT JOIN` 结果为 `0`），并抽样比对时间范围与任务 ID。
   - 切换线上前保留旧库及 `DATABASE_URL`；若异常，可在 Cloud Run 设置 `DB_PREFER_DATABASE_URL=true` 立即回退旧库，或回滚至上一 Revision。

## 常用命令

```bash
npm run dev                  # 开发预览（0.0.0.0:3000）
npm run dev:strict           # 严格网关鉴权开发模式（关闭免登录预览）
npm run build:node           # 构建生产 Nitro node-server 产物
npm run start                # 启动生产服务（监听 PORT，默认 3000 / 容器 8080）
npm run db:generate          # 根据 schema 生成 PostgreSQL 迁移 SQL
npm run db:migrate:dry-run   # 预演数据库迁移计划（区分安全/危险变更）
npm run db:migrate           # 执行安全迁移（拦截危险变更）
npm run test:unit            # 运行鉴权、权限清单与安全迁移单元测试
npm run test:api             # 运行构建后端 API + 网关鉴权冒烟测试
npm run test:cadence-timer   # 运行专注节律计时器持久化单元测试
```