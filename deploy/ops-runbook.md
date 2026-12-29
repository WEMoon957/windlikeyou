# Phase 2 部署与运维说明（未执行任何部署）

本文件只做**部署准备与预案**。截至 2026-12-21，线上站点 `37qgwfhvzw2rqqua630`（秋枫若葵，StaticWeb，公开可见）**未做任何改动**：没有创建 FunctionWeb、没有切换站点、没有初始化或迁移生产数据库、没有采购任何付费资源。

## 1. 需要明确授权后才能执行的事项

| 事项 | 当前状态 |
| --- | --- |
| 采购托管 PostgreSQL 与邮件服务 | 未采购（仅调研，见 §7 与供应商对比结论） |
| 初始化生产数据库（`server:migrate`）与内容种子（`server:seed`） | 未执行 |
| 创建 FunctionWeb 站点或把现有站点切换为 FunctionWeb | 未执行 |
| 生产部署、改域名 / DNS | 未执行 |
| 生产数据迁移、删除生产数据、覆盖用户云存档 | 未执行 |

## 2. 平台能力核验（只读，2026-12-21）

来源：`sites get --site-id 37qgwfhvzw2rqqua630`、`sites quota`（只读命令）与部署插件 `references/function-web-nodejs20.md`。

- 现有站点：StaticWeb，`access_policy=public`，域名 `37qgwfhvzw2rqqua630.traesite.cn`，时区 `Asia/Shanghai`。
- 路由配额：`qps_limit=100`，`daily_egress_limit_bytes=10737418240`（10 GiB/天）。
- 上传配额：FunctionWeb 单包 `max_file_bytes = max_total_bytes = 262144000`（250 MiB）；StaticWeb 单文件 1 GiB、最多 1000 个文件。
- 运行时形态：单个前台 Node.js 20 进程，监听 `0.0.0.0:$PORT`，`runtime.port` 必须等于实际监听端口；产物根目录只有 `build.output_dir`，外部依赖必须复制进产物。
- 平台明确要求：有状态数据必须放在外部存储，运行时只能写 `${TMPDIR:-/tmp}`；**禁止部署期数据库迁移**。
- 密钥注入：文档只提供 `execution_config.runtime.environment`（运行时环境变量），未见独立密钥管理服务；因此 `DATABASE_URL`、`MAIL_WEBHOOK_TOKEN`、`IP_HASH_SALT` 只能通过部署时的运行时环境注入，**不得写入仓库、构建产物或前端**（仓库内 `deploy/execution_config.json` 的 `environment` 保持为空）。
- 限流取 IP：服务端优先使用平台注入的 `x-request-ip`。只有确认网关会覆盖该请求头时才可保持 `TRUST_REQUEST_IP_HEADER=1`（默认）；若网关会透传客户端自带的同名头，必须置为 `0`，否则攻击者可伪造该头绕过按 IP 的限流。
- **未验证项（阻塞项）**：文档未承诺函数可向任意外部主机/端口（如 PostgreSQL 5432）发起出网连接，也未说明是否支持固定出口 IP 白名单。该能力必须用一次真实部署验证；若不满足，启用 §8 的独立 API 备用方案。

## 3. 部署产物（已准备，未部署）

| 文件 | 作用 |
| --- | --- |
| `deploy/build.sh` | POSIX sh：官方 registry `npm ci` → 前端 `tsc --noEmit` + `vite build --outDir build/public` → `esbuild` 打包 `server/src/index.ts` 为 `dist/server.cjs`（CJS，外部依赖保持外部）→ `npm prune --omit=dev` → 组装 `dist/`（`server.cjs`、`public/`、`run.sh`、`package.json`、`node_modules`）→ 产物自检 |
| `deploy/run.sh` | 前台启动：`NODE_ENV=production`、`PORT`（默认 8000）、`PUBLIC_DIR=./public`，`exec node server.cjs` |
| `deploy/execution_config.json` | 平台规定的固定结构：`nodejs20` / `build.sh` / `output_dir=dist` / `start_script=run.sh` / `port=8000` |
| `deploy/env.example` | 运行时环境变量模板（生产缺必需项会在启动时失败） |

已本地验证：`esbuild` 打包产物可加载（外部依赖解析正常，仅在缺少 `DATABASE_URL` 时按预期退出）；前端可构建到暂存目录；服务端测试覆盖「配置静态目录后 `/` 返回首页、未知路径 404」。

## 4. 上线步骤（需授权后执行）

1. 采购数据库与邮件服务，拿到连接串与令牌。
2. 在平台运行时环境注入 `deploy/env.example` 中的全部变量（`PORT=8000` 与 `runtime.port` 一致）。
3. 在**授权后**对生产库执行一次 `npm run server:migrate`（只建表，不含业务数据），再执行 `npm run server:seed`（导入已发布内容，含首条历史大事件 `milinna-palace-move`；内容来源与前端一致）。迁移与种子**不在 `build.sh` 中执行**。迁移如需撤回，只允许回滚最新一个已应用迁移：`npm run server:rollback`：当前最新为 0007（`-- --version 0007_email_notify_purpose.sql`，恢复原用途约束），之后依次是 0006（`-- --version 0006_clue_image_assets.sql`，撤线索配图列）、0005（`-- --version 0005_p0_integrity_fixes.sql`，恢复旧约束、不删业务数据）、0004（`-- --version 0004_historical_event_media.sql`，只删插画三列），再撤 0003（`-- --version 0003_historical_events.sql`，会删除 `historical_events` 表），执行前必须先备份。
4. 准备临时源码目录（含 `deploy/build.sh`、`deploy/run.sh`、`package.json`、`package-lock.json`、`src/`、`server/`、`public/`、`index.html`、配置文件），排除 `node_modules`、`dist`、`build`、`.env`、测试产物与凭据。
5. 创建 FunctionWeb 部署（`deployments create --type function-web`），等待终态；失败时按平台错误码处理，不重试未改动的源码。
6. 冒烟：`GET /health` 返回 `{"status":"ok"}`；`GET /` 返回首页；`GET /api/health` 返回 `db: ok`；`POST /api/game/session` 签发 HttpOnly Cookie；`GET /api/game/chapters` 只返回已发布章节。
7. 前端切换：重新构建并设置 `VITE_GAME_API_MODE=http`（同源部署时 `VITE_GAME_API_BASE` 留空），再发布前端；在此之前线上保持 local 模式不变。

## 5. 备份与恢复预案

- **备份**：数据库服务商开启自动备份与按时间点恢复（PITR）；另设每日一次逻辑备份（`pg_dump -Fc`）到独立对象存储，保留 ≥ 30 天；备份文件不得与生产库同账号同权限。
- **恢复目标（建议，待确认）**：RPO ≤ 24 小时（开启 PITR 后可降到分钟级），RTO ≤ 2 小时。
- **恢复步骤**：① 新建恢复库 → ② 用最近备份 + PITR 恢复到事故前时间点 → ③ 校验 `schema_migrations` 与关键表行数 → ④ 用只读实例验证 `/api/health` 与内容接口 → ⑤ 切换连接串并重启函数 → ⑥ 复核迁移记录与审计日志。
- **演练**：上线前至少在测试库完整演练一次「备份 → 恢复到新库 → 校验」，记录耗时；每季度复演。
- **不可篡改项**：`admin_audit_logs` 只追加（更新/删除被数据库拒绝），恢复后需保留审计链；用户云存档不得在恢复中被覆盖。

## 6. 监控与告警

- 存活与依赖：`/health`（进程）、`/api/health`（数据库）。
- 业务指标：429 比例（限流误伤）、5xx 比例、验证码发送失败数、`migration_records.status='failed'` 数量、数据库连接数与慢查询。
- 平台指标：站点 QPS（上限 100）与每日出网流量（上限 10 GiB）。数据库往返计入函数出网，需纳入容量评估。

## 7. 数据库与邮件服务（只调研，未采购）

- 约束：预算 USD 20–50/月；区域优先中国大陆；PostgreSQL 14+；SSL（`sslmode=require`）；公网可达 + IP 白名单；连接数 ≥ 20（单实例连接池上限 5）。
- 平台侧观察到函数运行在火山引擎华北（北京）区域，因此同云同区域的托管 PostgreSQL 延迟与出网成本最优；跨云/海外方案需额外评估延迟与合规。
- 具体候选、规格、价格与风险对比见 `docs/db-vendor-comparison.md`（含采购前必须自行核验的条目与来源链接）；采购前需以控制台实际报价核验。

## 8. 独立 API 备用方案（方案 B）

若 FunctionWeb 无法满足数据库出网、密钥管理或稳定连接要求：

1. 在可控的容器/云主机上部署同一份 `server/`（同一 `build.sh` 产物：`node dist/server.cjs`，前置 HTTPS 反向代理），数据库放在同 VPC 内。
2. 前端构建参数：`VITE_GAME_API_MODE=http`、`VITE_GAME_API_BASE=https://api.<域名>`。
3. 服务端 `ALLOWED_ORIGINS` 填站点域名；跨站 Cookie 需要 `SameSite=None; Secure`——服务端已支持：设 `SESSION_COOKIE_SAME_SITE=none` 即会签发 `SameSite=None; Secure`（`none` 模式自动带 `Secure`，与 `SESSION_COOKIE_SECURE=never` 互斥，配置即启动失败）。若浏览器策略仍不可用，可再开启 `SESSION_TOKEN_IN_BODY=1`：服务端在会话响应体里下发令牌，前端会存进 `sessionStorage` 并改用 `Authorization: Bearer <令牌>`（已实现并有测试覆盖）。令牌进入响应体后即可被脚本读取，因此该开关默认关闭，只在确有必要时开启。
4. 独立 API 域名需要单独的证书、限流与日志留存；不得把数据库端口暴露到公网。

## 9. 上线前检查清单

- [ ] `deploy/build.sh`、`deploy/run.sh` 为 POSIX sh（无 bash 语法、无绝对路径）、可执行。
- [ ] 产物根目录仅 `dist/`，含 `server.cjs`、可执行 `run.sh`、`public/index.html`、`node_modules`。
- [ ] 上传包不含 `node_modules`、`.env`、凭据、测试产物；`package-lock.json` 的 `resolved` 全部来自官方 registry。
- [ ] `runtime.port` 与 `PORT` 一致（8000），进程绑定 `0.0.0.0`，启动失败以非零退出。
- [ ] 生产环境变量齐全（生产禁止 `MAIL_PROVIDER=log`、禁止 `DATABASE_SSL=disable`）。
- [ ] 迁移与种子已在授权后执行；`build.sh` 不触碰数据库。
- [ ] 备份与恢复演练已完成并记录。
- [ ] 前端切换前，线上仍为 local 模式且功能无回归。
