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
3. 在**授权后**对生产库执行一次 `npm run server:migrate`（只建表，不含业务数据），再执行 `npm run server:seed`（导入已发布内容，含首条历史大事件 `milinna-palace-move`；内容来源与前端一致）。迁移与种子**不在 `build.sh` 中执行**。迁移如需撤回，只允许回滚最新一个已应用迁移：`npm run server:rollback`：当前最新为 0009（`-- --version 0009_commerce.sql`，会删除商业化 / 签到 / 埋点全部表并需先备份），之后依次是 0008（`-- --version 0008_skills.sql`，删除技能相关表并清理技能条件 / 效果）、0007（`-- --version 0007_email_notify_purpose.sql`，恢复原用途约束）、0006（`-- --version 0006_clue_image_assets.sql`，撤线索配图列）、0005（`-- --version 0005_p0_integrity_fixes.sql`，恢复旧约束、不删业务数据）、0004（`-- --version 0004_historical_event_media.sql`，只删插画三列），再撤 0003（`-- --version 0003_historical_events.sql`，会删除 `historical_events` 表），执行前必须先备份。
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

## 10. 商业化 / 支付 / 沙盒 / 埋点运维（0009 起，未执行）

> 以下步骤截至 2026-12-31 均**未在生产执行**：线上仍为 local 模式，未上架付费商品、未接入支付。阶段划分与取舍见 [docs/commercialization.md](../docs/commercialization.md) §7。

### 10.1 迁移 0009 与商品上架

- `server/migrations/0009_commerce.sql` 新增 `commerce_products` / `commerce_orders` / `payment_events` / `player_entitlement_grants` / `player_entitlements` / `redeem_codes` / `redeem_redemptions` / `player_checkins` / `telemetry_events` 九张表，并扩展 `admin_audit_logs.action` 约束（新增 `create_redeem_code`、`grant_entitlement`）。回滚脚本 `server/migrations/down/0009_commerce.down.sql`（同步删除上述全部表，先备份）。
- 执行顺序不变：授权后先 `npm run server:migrate`，再 `npm run server:seed`（按 code 幂等 upsert，只增改不删除）。迁移与种子**不在 `build.sh` 中执行**。
- 回滚：0009 现为最新迁移，`npm run server:rollback -- --version 0009_commerce.sql` 会删除上述九张表（含 `player_entitlement_grants`，**先备份**）；回滚 0009 后才能继续回滚 0008 / 0007 等更早迁移。
- 商品上架 = 在 `src/game/content/products.ts` 把目标商品 `status` 改为 `published` → 重新构建并部署前端 → 执行 `npm run server:seed`。种子按 code 幂等 upsert，下架一个商品需把前端状态改回 `draft` 后重新 seed（服务端不会删除多余行）。
- **章节商品上架前必须确认对应互动章节已发布且可完整通关**（不得售卖不存在的内容；验收清单见商业化方案 §8.2）。
- 当前商品状态：`support_small` / `support_medium` / `support_large` 已发布（一次性支持，无内容权益）；`chapter_game_4/5/6` 与 `membership_monthly/quarterly/yearly` 全部 `draft`。

### 10.2 商业化环境变量（追加到运行时环境）

| 变量 | 生产取值 | 说明 |
|---|---|---|
| `PAYMENT_PROVIDER` | 阶段 1 为 `none`；接入支付后为 `webhook` | `none` 时下单返回 503 `PAYMENT_UNAVAILABLE`；`webhook` 时启用回调并要求密钥 |
| `PAYMENT_WEBHOOK_SECRET` | 接入支付后注入 ≥16 位随机串 | 未接入时**不要设置**（空串会配置校验失败）；不得写入仓库、产物或前端 |
| `PAYMENT_WEBHOOK_TOLERANCE_SECONDS` | `300` | 回调时间戳容忍窗口（30–3600 秒） |
| `PAYMENT_CHECKOUT_URL` | 可选 | 收银台模板，可含 `{orderId}` / `{amount}`（分）/ `{currency}`；不设时为 `manual`（线下收款后回调） |
| `COMMERCE_SANDBOX` | `0` | **生产必须为 0**；设为 1 进程直接启动失败 |
| `TELEMETRY_ENABLED` | `1` | `0` 时 `POST /api/game/telemetry` 返回 202 `{accepted:0, disabled:true}` 且不落库 |

- `IP_HASH_SALT` 现同时用于埋点的 `visitor_hash`（访客去重）：**生产必须配置且保持稳定**。未配置时每次进程启动随机生成盐，重启或多实例会让同一访客被统计成多个访客，漏斗数据失真。
- 前端构建变量（不是服务端环境变量）：`VITE_TELEMETRY_ENDPOINT`（埋点地址，默认 `/api/game/telemetry`）、`VITE_TELEMETRY_ENABLED=0`（前端整体关闭埋点）、`VITE_COMMERCE_DEMO=1`（**仅本地演示模式**，生产构建不得设置）。

### 10.3 支付回调接入步骤（`PAYMENT_PROVIDER=webhook`）

1. 与支付渠道确认回调地址：`https://<站点域名>/api/game/payments/webhook`（POST，JSON）。
2. 确认渠道能按约定签名：请求头 `x-payment-timestamp`（Unix 秒）与 `x-payment-signature` = hex(`HMAC-SHA256(secret, "{timestamp}.{原始 body}")`)，可带 `sha256=` 前缀；**原始 body 必须逐字节一致**，网关若改写 body 会导致验签失败。
3. 在运行时环境注入 `PAYMENT_PROVIDER=webhook`、`PAYMENT_WEBHOOK_SECRET` 与（可选的）`PAYMENT_CHECKOUT_URL`，重新部署函数。
4. 事件体：`{eventId, type: 'payment.succeeded' | 'payment.refunded', orderId, amountCents?, currency?, providerRef?}`；`payment.succeeded` 必须带 `amountCents` 与 `currency`。
5. 联调（先小额真实订单）：
   - 下单拿到 `checkout`（`redirect` 跳转收银台 / `manual` 线下收款）；
   - 渠道回调成功后，`GET /api/game/me/orders` 确认订单 `paid`，`GET /api/game/me/entitlements` 确认权益到账，章节 `access.state = granted` 且可推进；
   - 重放同一 `eventId`（同一报文）→ 应返回 `{received:true, replayed:true}` 且不重复发放；同一 `eventId` 换订单号或改报文 → 409 `IDEMPOTENCY_CONFLICT`；
   - 改错金额或币种 → 应返回 409 `PAYMENT_AMOUNT_MISMATCH`（重放路径同样校验），订单状态不变；
   - 退款回调 → 订单 `cancelled`，该订单的发放流水被标记 `revoked_at` 并按剩余有效流水重算权益：退新单不动历史时长，退旧单才会缩短；单章 / 支持者权益在仍有其他有效流水时保留；
   - 订单已收款后商品下架（`retired`）仍应兑现权益（履约用不限状态商品查询）。
6. 异常处理：
   - `401 PAYMENT_SIGNATURE_INVALID`：先核对密钥与时间戳（服务器需 NTP 同步，超出 `PAYMENT_WEBHOOK_TOLERANCE_SECONDS` 窗口也会被拒），再核对网关是否改写原始 body 或丢失 `x-payment-*` 头。
   - `409 PAYMENT_AMOUNT_MISMATCH`：**不得手工改单放行**，按渠道流水核对后在渠道侧处理（退款或人工核查）。
   - `409 IDEMPOTENCY_CONFLICT`：同一 `eventId` 已用于另一订单或另一份报文；按渠道事件 ID 排查是否为渠道重复使用事件号，不要改库绕过。
   - `503 PAYMENT_UNAVAILABLE`：`PAYMENT_PROVIDER` 不是 `webhook` 或密钥未配置（回调接口未启用）。
   - 回调返回 5xx 时由渠道按重试策略重发；同 `eventId` 幂等，无需人工去重。
7. 应急关闭售卖：把 `PAYMENT_PROVIDER` 改回 `none` 并重新部署（下单立即返回 503）；需要时再把相关商品改回 `draft` 后重新 `npm run server:seed`。

### 10.4 沙盒模式（仅开发 / 测试 / 演示）

- 开启方式：**仅非生产环境**设 `COMMERCE_SANDBOX=1`。开启后未发布（`draft`）商品在目录可见可买，`POST /api/game/me/orders/:id/mock-pay` 可模拟支付成功。
- 生产环境设 `COMMERCE_SANDBOX=1` 会**启动失败**（fail-closed），这是有意设计，不要绕过。
- 单进程无人值守入口 `server/src/index-pglite.ts` 同样拒绝 `COMMERCE_SANDBOX=1`（它随后按生产对待）：沙盒联调请走标准入口（`server/src/index.ts` + 独立测试库）或服务端测试用例，不要为了联调在单进程入口上打开沙盒。
- 沙盒演练流程：`POST /api/game/me/orders`（带 `Idempotency-Key`，选一个 `draft` 章节商品）→ `POST /api/game/me/orders/{id}/mock-pay` → 查 entitlements / orders → 章节 `access.state = granted` → 推进成功。
- 只用独立的非生产数据库 / 环境演练；**沙盒订单不是营收，不得计入指标结论**。
- 本地前端演示：`VITE_COMMERCE_DEMO=1`（默认关闭）只显示带标注的模拟支付，**不产生真实支付与兑换码**；不得在生产构建中设置。

### 10.5 兑换码与权益发放

- 签发：`POST /api/game/admin/redeem-codes`（仅 `admin` 角色；请求体 `productCode` + `count` 1–50 / `maxUses` 1–1000 / `expiresInDays` / `note`）。**明文只在响应里返回一次**，库内只存 `code_hash`，遗失不可找回，只能作废或重发；签发写审计 `create_redeem_code`。
- 兑换：`POST /api/game/me/redeem`（需 `Idempotency-Key`）；同一用户同一码只能兑换一次；无效 404 `REDEEM_CODE_INVALID`，已用 409 `REDEEM_CODE_USED`。兑换成功同样写权益发放流水（`source = 'redeem'`，`order_id` 为 NULL），权益按剩余有效流水重算。
- 会员时长按流水累加（从「当前到期时间与本次发放时间中较晚者」起加天数）；退款只作废对应订单的流水，不会误收其他订单或兑换码发放的时长。
- 人工发放权益对应审计动作 `grant_entitlement`；当前未提供独立管理接口（操作入口待确认）。
- 审计表 `admin_audit_logs` 只追加，更新 / 删除会被数据库拒绝；恢复备份时需保留审计链。

### 10.6 埋点与指标

- 上报：`POST /api/game/telemetry`，匿名可写，批量 1–50 条，props 只接受标量且最多 20 个键（键名命中邮箱 / 手机号 / 令牌 / 身份字段黑名单整批 400），顶层身份字段会被站点中间件拒绝，按 IP 限流 60 次/分钟；`TELEMETRY_ENABLED=0` 时返回 202 `{accepted:0, disabled:true}` 且不落库。
- 查看：`GET /api/game/admin/metrics?days=7`（**仅 `admin` 角色**；作者不可读营收数据；`days` 夹到 1–90），返回访客、事件、激活漏斗、付费漏斗、营收（含 `byCurrency`，多币种混用时 `currency = MIXED` 且 `grossCents = 0`）、签到留存（比较基准按东八区日期）；口径见 `docs/commercialization.md` §5。
- 数据边界：`telemetry_events` 不存原始 IP（`visitor_hash` 为加盐 IP 哈希）；`user_id` 可空（游客也能进漏斗）。
- 容量：`telemetry_events` 只增不删，当前没有自动清理 / 归档任务；上线阶段 1 后按周观察表增长与数据库容量，保留期与归档策略**待确认**。
- 前端：`src/lib/telemetry.ts` 批量上报、失败不阻塞主流程、连续失败自动停发（重新进入页面后恢复）；构建期可用 `VITE_TELEMETRY_ENABLED=0` 整体关闭。
- 线上仍是 local 模式时没有服务端可写，埋点上报无处落库；要积累数据必须先完成部署并切 `http` 模式（或至少把 `VITE_TELEMETRY_ENDPOINT` 指向已部署的服务端）。

### 10.7 监控与告警（商业化追加）

- 回调异常：`401 PAYMENT_SIGNATURE_INVALID`、`409 PAYMENT_AMOUNT_MISMATCH`、`409 ORDER_NOT_PAYABLE`、`503 PAYMENT_UNAVAILABLE` 出现次数（应接近 0，非 0 当日排查）。
- 订单：`paid` 订单数与渠道流水核对；过期未支付订单（`expired`）占比；退款（`cancelled`）订单数。
- 埋点：429 比例（按 IP 60 次/分钟限流）、`telemetry_events` 日增量、指标查询 5xx。
- 接口限流：写接口（下单 / 模拟支付 / 兑换）按玩家 20 次/分钟；读接口 `entitlements` / `orders` 按用户 120 次/分钟；`catalog` 按 IP 120 次/分钟（`server/src/modules/commerce/routes.ts`）；关注 429 比例避免误伤。
- 埋点校验：props 超 20 键或命中身份 / 令牌键名黑名单会整批 400 `VALIDATION_FAILED`，异常升高时检查前端上报字段。

### 10.8 巡检清单（商业化追加，上线后每周）

- [ ] `/health` 与 `/api/health` 正常；管理员会话下 `GET /api/game/admin/metrics?days=7` 可返回（作者会话应被拒绝）。
- [ ] `PAYMENT_PROVIDER` 与所处阶段一致（阶段 1 应为 `none`）；生产 `COMMERCE_SANDBOX=0`。
- [ ] `IP_HASH_SALT` 已配置且未变更（访客去重稳定）。
- [ ] 近 7 天无 `PAYMENT_SIGNATURE_INVALID` / `PAYMENT_AMOUNT_MISMATCH` / 回调 `IDEMPOTENCY_CONFLICT`；`paid` 订单与渠道流水一致。
- [ ] 兑换码消耗正常；审计日志可追溯到 `create_redeem_code` 记录。
- [ ] `telemetry_events` 体积与数据库容量在预算内。
- [ ] 若已上架付费章节：确认对应章节仍为 `published` 且可通关（下架章节时同步下架商品并重新 seed）。

## 11. 上线与上架工具（本轮新增，未执行）

以下命令都在**未部署**状态下验证过（测试环境 / 隔离副本），尚未在生产执行。

### 11.1 部署后冒烟

```sh
# 默认 http://127.0.0.1:8000，可用位置参数或 SMOKE_BASE_URL 覆盖
npm run server:smoke -- https://<站点域名> --json

# 切流前强校验前端构建模式：只有 http 才允许继续
SMOKE_EXPECT_API_MODE=http npm run server:smoke -- https://<站点域名>
```

- 11 项检查：存活、数据库、首页、会话、商品目录、权益、章节（含免费章节）、下单、埋点、指标未授权访问、前端模式标记。
- 任一「失败」退出码为 1；「提示」不影响退出码（例如支付未接入、无免费章节、首页未挂载前端产物）。
- 冒烟会写一条 `page_view` 埋点（`props.smoke = '1'`），统计时按需过滤；不会发起任何支付。
- 模式标记来自构建期写入的 `<meta name="qf-api-mode">`；没有该标记通常意味着旧构建或 `PUBLIC_DIR` 未挂载。

### 11.2 付费章节上架前置校验

```sh
# 真实库（读 DATABASE_URL，只读）
npm run server:preflight -- game-4 --expect-status published

# 进程内 PGlite（需要已迁移并灌过种子的数据目录）
npm run server:preflight -- game-4 --pglite /path/to/pglite-dir --json
```

- 阻断项不通过即非零退出，**不要上架**；提醒项需要人确认（是否还剩免费章节、是否有存量玩家进度与存档指向该章）。
- 校验只读，不执行迁移、不写库。上架动作仍是：改 `src/game/content/products.ts` 的 `status` → `npm run server:seed` → 重新跑一次前置校验。

### 11.3 章节更新邮件提醒

```sh
# 群发（仅管理员；只发给账号 + 有效 + 已订阅）
curl -X POST https://<站点域名>/api/game/admin/notify \
  -H 'content-type: application/json' \
  -H "authorization: Bearer $ADMIN_SESSION_TOKEN" \
  -d '{"chapterCode":"game-4","subject":"新章节上线","body":"第四章已开放"}'
```

- 发送前确认邮件通道可用（生产 `MAIL_PROVIDER=webhook`）；单个邮箱失败不中断，结果看返回的 `{recipients, sent, failed}` 与 `notify_campaigns`。
- 玩家侧入口在「我的进度」页（仅云端模式的账号可见）。
- 群发是**对外发送邮件**的不可逆动作：执行前确认文案、收件范围与退订提示；建议先在非生产环境演练。

### 11.4 巡检追加项

- [ ] 冒烟全绿，且 `SMOKE_EXPECT_API_MODE` 与实际构建一致。
- [ ] 付费章节上架前的前置校验报告无阻断项。
- [ ] `notify_campaigns` 的失败数异常时先查邮件网关，再决定是否重发（重发会产生新记录，不会去重）。

## 12. 自建开源 PostgreSQL（本轮新增，已在本机实测）

**决定：不采购托管数据库，改为自建开源 PostgreSQL。** PostgreSQL 本身是开源软件，换成 MySQL / SQLite 等其他引擎
等于重写数据层（现有 schema 依赖 `jsonb`、数组、`make_interval`、部分唯一索引、`ON CONFLICT ... WHERE`、`FOR UPDATE OF`、advisory lock 等），
因此保持 PostgreSQL，只把「托管服务」换成「自建」。完整步骤见 [deploy/postgres/README.md](postgres/README.md)。

### 12.1 启动与初始化

```sh
cd deploy/postgres && cp env.example .env   # 填强密码
docker compose up -d                        # 未设 POSTGRES_PASSWORD 会直接失败
```

```sh
export DATABASE_URL='postgresql://qiufeng:<密码>@127.0.0.1:5432/qiufeng'
export DATABASE_SSL=disable
npm run server:migrate && npm run server:seed
```

- 默认只绑定 `127.0.0.1`，数据库不对外网暴露；应用在容器里时接入同一网络、主机名用 `postgres`。
- **生产环境默认必须加密连接**：`DATABASE_SSL=disable` 会启动失败；同机 / 同私有网络时必须显式加 `DATABASE_PRIVATE_NETWORK=1` 才放行，并在启动日志里打 warn。跨主机或跨公网不要这样做。

### 12.2 本机实测记录（PostgreSQL 16.16，容器）

| 步骤 | 结果 |
|---|---|
| `npm run server:migrate` | 9 个迁移全部应用 |
| `npm run server:rollback`（回滚最新 0009） | 成功，剩余 0001–0008；down 脚本在真实 PostgreSQL 上验证通过 |
| 再次 `npm run server:migrate` | 只补 0009，其余跳过 |
| `npm run server:seed` | 章节 6 / 节点 134 / 商品 9 / 资产 96 幂等灌入 |
| 生产模式启动（`DATABASE_SSL=disable` + `DATABASE_PRIVATE_NETWORK=1`） | 正常启动并打 warn |
| 生产模式启动（不加 `DATABASE_PRIVATE_NETWORK`） | **启动失败**（exit 1，提示需显式声明） |
| `npm run server:smoke` | 通过 8 / 提示 3 / 失败 0（提示项：前端产物未挂载、支付未接入、首页无模式标记） |

### 12.3 备份与巡检

- 每日 `pg_dump -Fc` 逻辑备份，保留 ≥ 30 天，备份文件与生产库不同账号不同权限；需要更小 RPO 时自行加 WAL 归档（本 compose 未预置）。
- 巡检追加：`pg_stat_activity` 连接数、磁盘占用、备份是否成功、`schema_migrations` 与内容种子是否与预期一致。
- 与 PGlite 单进程模式的取舍见 `deploy/postgres/README.md` §6：**正式运营用自建 PostgreSQL**，PGlite 只适合演示与过渡。
