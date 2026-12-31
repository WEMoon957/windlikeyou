# 商业化方案（底座已实现，尚未开启）

| 项目 | 内容 |
|---|---|
| 文档定位 | 商业化、留存与数据的方案、指标口径与落地路线；**不是上线承诺** |
| 当前阶段 | 阶段 0：底座已实现并通过测试；线上仍为 local 模式，后端未部署，未上架付费商品，未接入支付渠道 |
| 代码位置 | 迁移 `server/migrations/0009_commerce.sql`；服务端 `server/src/modules/{commerce,checkin,telemetry}`；前端 `src/game/pages/GameMembership.tsx`、`src/game/components/PaywallDialog.tsx`、`src/lib/telemetry.ts` |
| 相关文档 | [docs/api-contract.md](api-contract.md)（接口契约 §10）、[deploy/ops-runbook.md](../deploy/ops-runbook.md)（运维 §10）、[deploy/env.example](../deploy/env.example) |

> 文中的价格、转化率与阈值全部是**假设值**，用于验证链路与需求，不是最终定价，也不构成营收承诺。

## 1. 现状诊断（基于仓库事实）

### 1.1 产品与技术栈

| 项 | 现状 |
|---|---|
| 产品 | 东方奇幻原创小说站点 + 互动叙事游戏《秋枫若葵·枫国纪事》 |
| 前端 | React + Vite + TypeScript；站点页面 + 游戏区（`#/game`，数据驱动视觉小说引擎） |
| 后端 | Express + PostgreSQL（`server/`），测试用 PGlite；会话、存档、推进、作者内容管理、资产、技能已实现 |
| 线上运行形态 | **仍为 local 模式**：纯前端，玩家数据存 localStorage（`qf-game:*`），无真实账号与业务数据落库 |
| 部署 | 真实后端**尚未部署到线上**；托管 PostgreSQL 与邮件服务**尚未采购**（见 [docs/db-vendor-comparison.md](db-vendor-comparison.md)） |

### 1.2 可玩内容规模

| 内容 | 数量 | 说明 |
|---|---|---|
| 可玩互动章节 | 2 章 | 《无声之城》（第二章，47 个剧情节点、3 个结局）、《摘星台的琴》（第三章，87 个剧情节点、3 个结局） |
| 小说正文 | 6 章 | 第一至第六章；第四至第六章为小说正文，**不代表已推出对应互动游戏章节** |
| 已上架的付费内容 | 0 | 三个一次性「支持创作」商品已发布（无内容权益）；章节与会员商品全部为 `draft` |

### 1.3 商业化起点

- 本轮之前，**仓库没有任何变现、权益、订单、兑换码、签到或埋点机制**。
- 本次首次引入「商业化底座 + 留存 + 数据」：数据库迁移、服务端模块、前端入口与测试均已实现（见 §3）。
- 线上既没有账号体系（local 模式），也没有真实流量数据；目前所有关于付费率、ARPPU 的讨论都只是假设。

## 2. 商业化思路与优先级依据

### 2.1 目标口径

「长期冲击千万元营收」是**目标，不是承诺**。下面的算式与数字全部为假设，只用于回答一个问题：要走到千万级，需要哪些变量同时成立？

### 2.2 可复算的算式

按年计算：

```
年营收 = MAU × 付费率 × 月 ARPPU × 12
```

其中 MAU 为月活跃用户数，付费率为当月发生付费的 MAU 占比，月 ARPPU = 月付费收入 ÷ 当月付费用户数（含单章购买、会员与支持创作分摊）。

目标 1,000 万元/年 ⇔ 月均约 83.3 万元 ⇔ `MAU × 付费率 × 月 ARPPU ≈ 833,333`。几组能凑到这个数的组合（均为假设）：

| 组合 | MAU | 付费率 | 月 ARPPU | 年营收 |
|---|---|---|---|---|
| A（高客单） | 100,000 | 10% | ¥83 | ¥9,960,000 |
| B（中规模） | 300,000 | 5% | ¥56 | ¥10,080,000 |
| C（大规模） | 1,000,000 | 3% | ¥28 | ¥10,080,000 |
| 对照：早期量级 | 1,000 | 2% | ¥20 | ¥4,800 |

（验算 C 行：1,000,000 × 3% = 30,000 付费用户 × ¥28 = ¥840,000/月 × 12 = ¥10,080,000。）

### 2.3 这组算式说明什么

| 观察 | 含义 |
|---|---|
| 千万级需要**数万月付费用户** | 即使月 ARPPU 到 ¥83，也要 1 万月付费用户；按 3% 付费率折算需要百万 MAU |
| 月 ARPPU 受当前定价上限制约 | 会员月卡 ¥18、单章 ¥12–15（假设值），需要多章购买、季/年卡与支持创作把 ARPPU 抬上去 |
| 早期量级与目标差约 3 个数量级 | 流量与内容规模是主要瓶颈，定价微调无法弥补 |
| 没有漏斗数据就无法判断卡在哪 | 不知道是 page_view → chapter_start 流失，还是 paywall → 付费流失 |

### 2.4 优先级

**先让漏斗可测量 → 再让付费可闭环 → 再谈规模。**

1. **可测量**：埋点、激活漏斗、付费漏斗、指标看板先上线，否则任何定价与内容决策都是拍脑袋。
2. **可闭环**：订单、权益、门禁、兑换码、退款与对账走通，先不急着定最终价格。
3. **再规模**：单价、会员续费与内容产能经真实数据验证后，才谈拉新与投放。

## 3. 已交付能力与未开启部分

### 3.1 数据库迁移

`server/migrations/0009_commerce.sql`（回滚 `server/migrations/down/0009_commerce.down.sql`，同步删除以下全部表）新增：

| 表 | 作用 | 关键约束 |
|---|---|---|
| `commerce_products` | 商品目录：`code` / `kind`（`chapter` / `membership` / `support`）/ `title` / `description` / `price_cents` / `currency` / `chapter_code` / `duration_days` / `status` / `sort_order` | 同一章节最多一个在售商品（唯一索引 `commerce_products_chapter_key`） |
| `commerce_orders` | 订单：`status` = `created` / `paid` / `expired` / `cancelled`，`provider` = `none` / `sandbox` / `webhook` | 创建后 30 分钟过期（`expires_at`） |
| `payment_events` | 支付回调事件 | `UNIQUE (provider, event_id)`，重放保护（重放时校验订单号与报文指纹） |
| `player_entitlement_grants` | 权益发放流水：`user_id` / `order_id`（兑换码为 NULL）/ `source` = `order` / `redeem` / `kind` / `code` / `days` / `granted_at` / `revoked_at` | 一笔订单最多一条流水（部分唯一索引 `player_entitlement_grants_order_key`，`WHERE order_id IS NOT NULL`） |
| `player_entitlements` | 玩家当前有效权益：`kind` = `chapter` / `membership` / `supporter` | 由「剩余有效流水」重算的结果（不再是最后一次发放的覆盖）；会员有 `expires_at`；`UNIQUE (user_id, kind, code)` |
| `redeem_codes` / `redeem_redemptions` | 兑换码（**只存哈希**）与兑换记录 | 同一用户同一码只能兑换一次（`UNIQUE (code_id, user_id)`） |
| `player_checkins` | 每日签到 | `UNIQUE (user_id, checkin_date)` |
| `telemetry_events` | 埋点事件：`visitor_hash`（加盐 IP 哈希）、`user_id`（可空）、`event_name`、`chapter_code`、`props`、`client_ts` | 不存原始 IP |

审计表 `admin_audit_logs` 的 `action` 约束新增 `create_redeem_code`、`grant_entitlement`。

### 3.2 服务端模块

| 模块 | 端点 | 说明 |
|---|---|---|
| commerce | `GET /api/game/commerce/catalog` | 公开商品目录；带会话时不进公共缓存（`no-store`）；按 IP 限流 120 次/分钟 |
| commerce | `GET /api/game/me/entitlements` | 当前玩家权益（单章解锁、会员到期时间、支持者标记；已过期会员不返回，等价未开通）；按用户限流 120 次/分钟 |
| commerce | `GET /api/game/me/orders?limit=` | 最近订单（`limit` 取整并夹到 1–50，默认 20，非整数不再 500）；按用户限流 120 次/分钟 |
| commerce | `POST /api/game/me/orders` | 下单，需 `Idempotency-Key`；**金额取服务端商品目录**；新建 201，重放 200 |
| commerce | `POST /api/game/me/orders/:id/mock-pay` | 模拟支付，**仅沙盒**（`COMMERCE_SANDBOX=1`） |
| commerce | `POST /api/game/me/redeem` | 兑换码兑换，需 `Idempotency-Key` |
| commerce | `POST /api/game/admin/redeem-codes` | 签发兑换码，仅 `admin` 角色；明文只返回一次 |
| commerce | `POST /api/game/payments/webhook` | 支付回调（见下） |
| checkin | `GET /api/game/me/checkin`、`POST /api/game/me/checkin` | 查询 / 签到（需幂等键）；自然日按东八区；奖励 2/3/4/5（连续天数 +1，封顶 5），会员期间翻倍；发放到 `player_resources.insight`（心得，用于升级技能） |
| telemetry | `POST /api/game/telemetry` | 匿名可写，批量 ≤ 50 条，属性只接受标量且最多 20 个键（键名命中邮箱 / 手机号 / 令牌 / 身份字段黑名单则 400），身份字段被站点中间件拒绝，按 IP 限流 60 次/分钟；`TELEMETRY_ENABLED=0` 时返回 202 `{accepted:0, disabled:true}` 且不落库 |
| telemetry | `GET /api/game/admin/metrics?days=7` | **仅 `admin` 角色**（作者不可读营收），返回访客、事件、两条漏斗、营收（含 `byCurrency`）、留存（见 §5） |

**支付回调规则**：

- 挂在 `express.json` / `originGuard` 之前，用 `express.raw` 取原始字节；
- 验签 `HMAC-SHA256(secret, "{x-payment-timestamp}.{rawBody}")`；请求头 `x-payment-timestamp`（Unix 秒）与 `x-payment-signature`（hex，可带 `sha256=` 前缀）；时间戳容忍窗口默认 300 秒（`PAYMENT_WEBHOOK_TOLERANCE_SECONDS`，30–3600）；验签失败 401 `PAYMENT_SIGNATURE_INVALID`；
- 事件体 `{eventId, type: 'payment.succeeded' | 'payment.refunded', orderId, amountCents?, currency?, providerRef?}`；
- 金额或币种与订单不一致返回 409 `PAYMENT_AMOUNT_MISMATCH`（**重放路径同样校验**）；
- 同一 `eventId` 重放：读回原记录，**订单号或报文指纹不一致一律 409 `IDEMPOTENCY_CONFLICT`**；完全一致才返回 `{received:true, replayed:true}` 且不重复发放；
- 退款：关闭订单并把该订单的发放流水标记 `revoked_at`，再按剩余有效流水重算权益（见下）；
- 履约用不限状态的商品查询：订单已收款后商品即使下架（`retired`）也照常兑现权益；
- 支付回调未启用（`PAYMENT_PROVIDER ≠ webhook`）返回 503 `PAYMENT_UNAVAILABLE`。

**权益流水与会员时长**（`player_entitlement_grants`）：

- 权益行 `player_entitlements` 是「按剩余有效流水重算的结果」，流水是来源；一笔订单最多一条流水（部分唯一索引），重复入账不会重复发放；兑换码发放同样写流水（`source = 'redeem'`，`order_id` 为 NULL）。
- 会员时长按流水时间顺序逐条累加：**从「当前到期时间与本次发放时间中较晚者」起加天数**（续费顺延；过期后重新购买从新发放时间起算）。
- 退款只作废该订单的流水再重算：**退新单不会动历史时长，退旧单才会缩短**；单章与支持者权益在仍有其他有效流水时保留，否则删除。
- 会员过期后在接口中返回 `membership: null`（等价于未开通），章节门禁与签到翻倍只认有效会员。

**章节门禁**：

- 推进（`POST /api/game/me/advance`）与读节点（`GET /api/game/chapters/:id/nodes`）都会检查「是否存在已发布章节商品 + 玩家是否有单章权益或有效会员」，未解锁返回 403 `PAYWALL_REQUIRED`（`details` 含 `chapterId` / `productCode` / `priceCents` / `currency`）；
- 章节列表 `GET /api/game/chapters` 增加 `access: {state: 'free' | 'granted' | 'locked', productCode?, priceCents?, currency?}`；
- **没有章节商品即免费**（向后兼容，现有两章不受影响）。

**新增错误码**：`PRODUCT_NOT_FOUND`(404)、`PAYMENT_UNAVAILABLE`(503)、`PAYWALL_REQUIRED`(403)、`ORDER_NOT_FOUND`(404)、`ORDER_NOT_PAYABLE`(409)、`PAYMENT_SIGNATURE_INVALID`(401)、`PAYMENT_AMOUNT_MISMATCH`(409)、`REDEEM_CODE_INVALID`(404)、`REDEEM_CODE_USED`(409)；另复用既有 `IDEMPOTENCY_CONFLICT`(409，支付回调重放时订单号或报文指纹不一致)。

**配置（`server/src/config.ts`）**：

| 变量 | 取值 | 默认 | 说明 |
|---|---|---|---|
| `PAYMENT_PROVIDER` | `none` / `webhook` | `none` | `none` 时下单返回 503 `PAYMENT_UNAVAILABLE`（兑换码仍可用） |
| `PAYMENT_WEBHOOK_SECRET` | ≥16 位 | — | `PAYMENT_PROVIDER=webhook` 时必填，否则启动失败 |
| `PAYMENT_WEBHOOK_TOLERANCE_SECONDS` | 30–3600 | `300` | 回调时间戳容忍窗口 |
| `PAYMENT_CHECKOUT_URL` | URL | — | 可含 `{orderId}` / `{amount}`（分）/ `{currency}` 占位符；不配时结算信息为 `manual` |
| `COMMERCE_SANDBOX` | `0` / `1` | `0` | 开放模拟支付与未上架商品可见；**生产环境设为 1 会启动失败** |
| `TELEMETRY_ENABLED` | `0` / `1` | `1` | `0` 时埋点接口返回 202 且不落库 |

### 3.3 前端

| 位置 | 内容 |
|---|---|
| `src/lib/telemetry.ts` | 批量上报、失败不阻塞主流程、连续失败自动停发；事件名常量 `TELEMETRY_EVENTS`（`page_view`、`chapter_start`、`chapter_complete`、`ending_unlocked`、`paywall_impression`、`paywall_click`、`checkout_start`、`purchase_success`、`redeem_success`、`checkin`、`skill_upgrade`、`share`）；可用 `VITE_TELEMETRY_ENDPOINT`、`VITE_TELEMETRY_ENABLED=0` 覆盖 |
| `src/game/pages/GameMembership.tsx` | 路由 `#/game/membership`，导航「会员与解锁」：权益状态、每日签到、商品列表（支持 / 章节 / 会员分组）、兑换码、最近订单；**本地模式**显示「本地模式不提供真实支付，兑换码由服务端签发」并禁用购买与兑换按钮；**云端模式**下支付渠道未接入时提示「支付渠道尚未接入，可先登记意向」，点「购买」会记录购买意向（`checkout_start`） |
| `src/game/api/index.ts` | HTTP 模式 `ensureSession()`：大厅 / 我的进度 / 会员中心在读取玩家数据前先确保会话存在，避免首屏 401 停在「读取失败」 |
| `src/game/components/PaywallDialog.tsx` | 章节被门禁拦下时展示，记录 `paywall_impression` / `paywall_click` |
| 章节列表 | 显示「需解锁 ¥X / 已解锁」并提供解锁入口 |
| 本地模式 | `VITE_COMMERCE_DEMO=1` 打开演示模式（未上架商品可见 + 模拟支付，界面标注「演示模式，不会产生真实扣费」）；默认关闭；**本地模式永远不提供真实支付与兑换码**（兑换码由服务端签发）；每日签到在本地模式同样可用（`src/game/content/checkin.ts`） |

> 支持者徽章只按 `entitlements.supporter` 展示（会员不再隐含徽章）；本地模式与云端模式一致：已过期的会员等价于未开通（`membership` 返回 null）。
> 事件常量 `skill_upgrade`、`share` 已定义，当前代码中未见上报调用点（待补）。

### 3.4 测试现状

- 商业化相关服务端测试：`commerce.test.ts`（15，含退款双向回收、重放换单拒绝、limit 非整数）、`checkin.test.ts`（4）、`notify.test.ts`（4）、`telemetry.test.ts`（11，含队列留存 / 会员指标 / 渠道归因）、`smoke.test.ts`（4）、`commerce.preflight.test.ts`（9）。
- 全量服务端 **23 个测试文件、213 个用例**通过；全仓库 **55 个测试文件、603 个用例**通过；前端构建与服务端类型检查均通过。
- 前端新增 `commerce.local.test.ts`、`telemetry.test.ts`、`attribution.test.ts`、`share.test.ts`。
- 部署产物在隔离副本上跑通 `deploy/build.sh`；冒烟与上架前置校验的 CLI 均验证过退出码。

### 3.5 明确未开启的部分

| 项 | 现状 | 开启条件 |
|---|---|---|
| 会员商品 | `membership_monthly` / `membership_quarterly` / `membership_yearly` 全部 `draft` | 阶段 2–3 决策后改 `status: 'published'` 并重新 `npm run server:seed` |
| 章节商品 | `chapter_game_4` / `chapter_game_5` / `chapter_game_6` 全部 `draft` | 对应互动章节先达到「已发布且可完整通关」，再上架（§8） |
| 支付渠道 | 未接入，`PAYMENT_PROVIDER=none`；下单返回 503 `PAYMENT_UNAVAILABLE` | 阶段 2 接入渠道并配置 webhook 密钥 |
| 线上数据 | 线上仍是 local 模式，埋点无服务端可写，无真实订单与营收 | 阶段 1 部署后端并切换 |
| 沙盒 / 演示 | 仅非生产（`COMMERCE_SANDBOX=1`）与本地 `VITE_COMMERCE_DEMO=1` | 永不进入生产 |
| 已发布商品 | 仅三个「支持创作」商品（`support_small` ¥5、`support_medium` ¥15、`support_large` ¥50） | 一次性支持，无内容权益交付；用于验证下单 / 权益 / 对账链路并观察支持意向 |

## 4. 定价与商品策略（全部为假设值）

内容来源：`src/game/content/products.ts`（本地模式与服务端种子共用；种子按 `code` 幂等 upsert，只增改不删除）。

| code | kind | 价格 | 权益 / 时长 | 状态 |
|---|---|---|---|---|
| `support_small` | support | ¥5 | 一次性支持，无内容权益（支持者标记） | published |
| `support_medium` | support | ¥15 | 同上 | published |
| `support_large` | support | ¥50 | 同上 | published |
| `chapter_game_4` | chapter | ¥12 | 单章永久解锁（第四章互动章节） | draft |
| `chapter_game_5` | chapter | ¥12 | 单章永久解锁（第五章互动章节） | draft |
| `chapter_game_6` | chapter | ¥15 | 单章永久解锁（第六章互动章节） | draft |
| `membership_monthly` | membership | ¥18 / 30 天 | 有效期内解锁全部章节商品 | draft |
| `membership_quarterly` | membership | ¥48 / 90 天 | 同上（折合 ¥16/月） | draft |
| `membership_yearly` | membership | ¥128 / 365 天 | 同上（折合约 ¥10.7/月） | draft |

策略假设与依据：

| 策略 | 假设依据 |
|---|---|
| 单章 ¥12–15 | 常见的低门槛单章付费区间；先验证「愿不愿意为解锁买单」 |
| 月卡 ¥18 略高于单章 | 买两章（¥24–30）不如开月卡，把单章用户往会员引 |
| 季卡 ¥48 / 年卡 ¥128 | 用时长折扣锁定复购，抬升 ARPPU 与留存；年卡折合月 ¥10.7 作为价格锚点下沿 |
| 支持创作 ¥5 / ¥15 / ¥50 | 无权益交付，纯意向与情感付费；支付未接入时也能通过点击「购买」测出支持意愿 |

**这份定价不是最终定价。** 复核节点：首个付费章节上架并积累 4 周真实订单数据后（样本量阈值待确认），按以下信号复核：

- 各商品订单量与转化率（`paywall_click → checkout_start → purchase_success`）；
- 单章与会员的销量比（判断 ¥18 月卡是否在蚕食单章）；
- 退款率与客诉；
- 会员到期后的续费率（季 / 年卡上线满一个周期再看）。

调价 = 改 `src/game/content/products.ts` → `npm run server:seed`。**已产生订单的金额不随目录变化**（订单存 `amount_cents` 快照，回调按订单金额比对），对账与退款需注意新旧价格并存（口径待确认）。

## 5. 漏斗与指标口径

指标来源：`GET /api/game/admin/metrics?days=7`（`server/src/modules/telemetry/metrics.ts`），**仅 `admin` 角色**（作者不可读营收数据）；`days` 缺省 7，夹到 1–90，响应含 `range`。

| 区块 | 口径 |
|---|---|
| 访客 `visitors` | 按 `visitor_hash`（加盐 IP 哈希，不存原始 IP）去重；`total` 为窗口内总量，`daily` 按东八区自然日；`user_id` 可空，匿名也可进漏斗 |
| 事件 `events` | 按 `event_name` 计数与该事件的访客数 |
| 激活漏斗 `funnels.activation` | `page_view → chapter_start → chapter_complete`，每步含 `count` / `visitors` / `conversionFromPrevious` |
| 付费漏斗 `funnels.payment` | `paywall_impression → paywall_click → checkout_start → purchase_success`，同上 |
| 营收 `revenue` | 已支付订单数、总金额（分）与币种、`byCurrency` 按币种拆分、`byProduct` 按商品拆分（每项含币种）；多币种混用时 `currency = MIXED` 且 `grossCents = 0`（不硬加不同币种） |
| 留存 `retention` | 签到次数、签到人数、平均连续天数（比较基准按东八区日期） |

口径注意：

- `conversionFromPrevious` 按**去重访客**计算（本步访客数 ÷ 上一步访客数），不是事件次数；首步或上一步为 0 时为 `null`。
- 营收只统计窗口内 `status = 'paid'` 的订单；无订单时 `currency = 'CNY'`、`grossCents = 0`。
- 当前留存只有签到指标，**不是次日 / 7 日留存**；真正的回访留存需后续基于 `telemetry_events` 的访客复访补充（待补）。
- `skill_upgrade`、`share` 已在事件常量中定义，当前无上报调用点（待补）。
- 访客去重依赖 `IP_HASH_SALT` 的稳定性：生产未配置该盐时每次进程启动随机生成，重启或多实例会把同一访客算成多个访客（见运维手册 §10.2）。

### 5.1 上线后前 4 周盯的指标与阈值（待验证的假设）

> 以下阈值是**待验证的假设**，不是承诺；用于在数据出来前约定「什么算异常、异常时怎么动」。前 4 周首要目标是拿到基线，不是达成某个数。

| 指标 | 数据来源 | 假设阈值（待验证） | 连续低于阈值时 |
|---|---|---|---|
| 激活：`page_view → chapter_start` | 激活漏斗第 2 步 | ≥ 30% | 检查游戏入口曝光与首屏引导，不急着改付费 |
| 激活：`chapter_start → chapter_complete` | 激活漏斗第 3 步 | ≥ 25% | 优先改内容与剧情节奏，而非定价 |
| 付费意向：`paywall_impression → paywall_click` | 付费漏斗第 2 步 | ≥ 5% | 检查付费墙文案、权益说明与价格锚点 |
| 付费流程：`paywall_click → checkout_start` | 付费漏斗第 3 步 | ≥ 30% | 检查「购买」入口可达性与支付提示 |
| 付费成交：`checkout_start → purchase_success` | 付费漏斗第 4 步 | ≥ 50%（仅接入支付后有意义） | 检查支付跳转、失败提示与渠道稳定性 |
| 签到：签到次数 / 签到人数 / 平均连续天数 | `retention` | 平均连续天数 ≥ 1.5 天 | 检查签到入口与奖励感知（心得用途说明） |
| 营收：已支付订单数、金额（按币种与商品拆分） | `revenue` | 先记录基线，不设阈值 | 分析哪个商品有真实成交 |
| 数据量前提 | `visitors.total` | 周访客 ≥ 200 才解读百分比 | 样本不足时只看事件计数与定性反馈，**不从转化率下结论** |

## 6. 风险与红线

| 红线 | 具体要求 | 代码 / 流程保障 |
|---|---|---|
| 不得售卖不存在的内容 | 付费章节必须已发布且可完整通关，才能把对应商品改为 `published`；第四至第六章目前只有小说正文，章节商品保持 `draft` | 上架 = 改 `products.ts` + `npm run server:seed`；上架前人工核对（§8.2 验收清单） |
| 不得在生产开启沙盒 | `COMMERCE_SANDBOX=1` 会开放模拟支付与未上架商品；生产环境设 1 直接启动失败，单进程无人值守入口（`server/src/index-pglite.ts`）同样启动失败 | `server/src/config.ts` 与 `server/src/index-pglite.ts` 启动校验；本地演示 `VITE_COMMERCE_DEMO=1` 界面明确标注且默认关闭 |
| 不得把身份字段塞进埋点 | `props` 只接受标量、最多 20 个键；键名命中邮箱 / 手机号 / 令牌 / 身份字段黑名单（大小写不敏感，含下划线变体）整批 400；请求体出现身份字段被站点中间件整单拒绝 | 埋点 schema（`FORBIDDEN_PROP_KEY`）+ `rejectIdentityFields`；每批 ≤ 50 条，按 IP 限流 60 次/分钟 |
| 金额永远取服务端 | 下单金额取服务端商品目录；回调金额 / 币种与订单不一致返回 409 `PAYMENT_AMOUNT_MISMATCH` 并拒绝入账 | `runCreateOrder` 读 `commerce_products`；`settleFromWebhook` 比对 `amount_cents` / `currency` |
| 回调必须验签与防重放 | 验签失败 401 `PAYMENT_SIGNATURE_INVALID`；时间戳超出 300 秒窗口拒绝；同 `eventId` 重放须订单号与报文指纹一致（否则 409 `IDEMPOTENCY_CONFLICT`），一致则不重复发放；金额 / 币种校验在重放路径同样执行 | raw body 验签（挂在 `express.json` 之前）；`payment_events` 唯一约束 + 指纹比对 |
| 退款处理 | 退款关闭订单（`cancelled`）并把该订单的发放流水标记 `revoked_at`，再按剩余有效流水重算权益：**退新单不动历史时长，退旧单才会缩短**；单章与支持者权益在仍有其他有效流水时保留 | `refundFromWebhook` / `revokeOrderGrants` |
| 迟到的支付 | 订单创建后 30 分钟过期（`expires_at`）；**过期订单收到支付成功回调仍会兑现权益**（钱已收不能让人白付）；已关闭（`cancelled`）订单再收到成功回调返回 409 `ORDER_NOT_PAYABLE`；履约用不限状态商品查询（已收款后商品下架仍兑现） | `settleInTx` 状态机 |
| 兑换码安全 | 只存哈希（`redeem_codes.code_hash`），明文只在签发时返回一次；同一用户同一码只能兑换一次；签发与发放权益写审计日志 | `create_redeem_code` / `grant_entitlement` 审计动作；`admin` 角色限制 |
| 写接口幂等 | 下单、签到、兑换码兑换均需 `Idempotency-Key` | 同键重放返回首次结果，同键不同请求体 `IDEMPOTENCY_CONFLICT` |
| 接口限流 | 写接口（下单 / 模拟支付 / 兑换）按玩家 20 次/分钟；读接口 `entitlements` / `orders` 按用户 120 次/分钟；`catalog` 按 IP 120 次/分钟 | `server/src/modules/commerce/routes.ts` |
| 不承诺收益 | 对外文案与宣传不得把假设定价、阈值或「千万元营收」写成承诺或保底 | 本文档 §2 的目标口径 |

## 7. 分阶段落地与营收验证建议

### 阶段 0 · 现状（已完成底座）

| 项 | 内容 |
|---|---|
| 做什么 | 完成商业化底座与测试（迁移 0009、commerce / checkin / telemetry、前端「会员与解锁」页、付费墙与埋点客户端）；线上不做改动 |
| 验证什么 | 底座在真实 Express + PGlite 下语义正确（约束、幂等、验签、门禁、退款回收） |
| 通过标准 | 服务端 20 文件 190 用例通过；前端构建通过；文档齐备；生产配置未开启任何售卖 |
| 不通过怎么办 | 修复到通过再进阶段 1；期间线上保持 local 模式 |

### 阶段 1 · 数据与需求验证（不接支付也能测意向）

| 项 | 内容 |
|---|---|
| 做什么 | 按 [deploy/ops-runbook.md](../deploy/ops-runbook.md) §4 完成首次部署与迁移（含 0009）；`PAYMENT_PROVIDER=none`、`COMMERCE_SANDBOX=0`、`TELEMETRY_ENABLED=1`；会员与章节商品保持 `draft`；开启埋点与指标看板；「会员与解锁」页展示三个支持创作商品，云端模式下点「购买」时提示未接入并记录购买意向（`checkout_start`），本地模式禁用购买与兑换按钮；前端切 `http` 模式（或把 `VITE_TELEMETRY_ENDPOINT` 指向已部署服务端） |
| 验证什么 | 内容能否把访客带进章节并读完；是否有真实用户愿意点付费入口；会话、埋点、签到在真实流量下是否稳定 |
| 通过标准（假设） | 4 周内激活漏斗可稳定统计，且 `page_view → chapter_start ≥ 30%`、`chapter_start → chapter_complete ≥ 25%`；有可观察的购买点击（`checkout_start`）与非零支持意向；无埋点 / 会话类线上故障 |
| 不通过怎么办 | 激活漏斗断层 → 改内容与入口，不上付费；几乎无人点购买 → 先补内容与用户规模，推迟阶段 2；周访客 < 200 → 延长观察期，不做定价结论 |

> 阶段 1 没有已发布章节商品，因此不会出现 `paywall_impression` / `paywall_click`，付费意向看支持商品的 `checkout_start`。若要在非生产环境演练章节门禁，用沙盒模式（不计营收）。

### 阶段 2 · 接入支付与上架首个付费内容

| 项 | 内容 |
|---|---|
| 做什么 | 接入真实支付渠道（`PAYMENT_PROVIDER=webhook`、`PAYMENT_WEBHOOK_SECRET`，按渠道决定是否配 `PAYMENT_CHECKOUT_URL`，具体收银台形式待确认）；选**一个已发布且可完整通关**的互动章节，把对应章节商品改为 `published`（具体选哪章待产品确认）；渠道侧配置回调 `/api/game/payments/webhook`；用小额真实订单验证「下单 → 支付 → 入账 → 解锁 → 退款」全链路 |
| 验证什么 | 真实付费漏斗各步转化；单章定价与支付体验；金额一致性、回调验签、退款回收与对账是否成立 |
| 通过标准（假设） | 4 周内 `paywall_click → checkout_start ≥ 30%`、`checkout_start → purchase_success ≥ 50%`；订单与渠道流水 100% 对账一致；退款能正确回收权益且无客诉；累计真实订单 ≥ 20 笔（样本阈值待确认）后定价结论才有意义 |
| 不通过怎么办 | 回调 / 对账异常 → 立刻把 `PAYMENT_PROVIDER` 回 `none`、商品回 `draft` 并重新 seed，暂停售卖；转化低 → 回阶段 1 调整文案、价格锚点或章节选择后重跑 |

### 阶段 3 · 会员与留存放大

| 项 | 内容 |
|---|---|
| 做什么 | 上架会员（月 / 季 / 年）；上架第二、第三个付费章节；用签到与兑换码做活动 / 补偿 / 渠道运营；按阶段 2 数据复核定价 |
| 验证什么 | 会员与单章的结构（会员是否替代单章）；会员续费率；月 ARPPU；签到留存 |
| 通过标准（假设） | 月 ARPPU ≥ ¥25；月卡到期续费率 ≥ 30%；付费率 ≥ 2%；签到平均连续天数 ≥ 1.5 天；退款率 ≤ 5% |
| 不通过怎么办 | 续费率低 → 调会员权益 / 时长 / 价格后重跑 seed；留存差 → 加强签到与内容更新节奏；仍无起色 → 不做投放扩张，回到内容产能 |

### 阶段 4 · 规模化

| 项 | 内容 |
|---|---|
| 做什么 | 单位经济模型成立后再做拉新与投放（内容分发、渠道合作）；保持内容供给节奏；按渠道核算 ROI |
| 验证什么 | CAC 与 LTV 的关系；规模放大后漏斗与留存是否保持 |
| 通过标准（假设） | LTV > CAC × 3 或回收周期 ≤ 3 个月（口径待确认）；流量放大到阶段 3 的 10 倍后付费率与留存不显著下降；§2.2 的千万级算式至少两项参数（MAU / 付费率 / ARPPU）靠近组合 A–C |
| 不通过怎么办 | 收缩付费投放，回到阶段 3；不用补贴买付费单 |

## 8. 后续内容产能建议

付费内容的瓶颈不是支付通道，而是**互动章节的改编速度**：当前可玩 2 章（《无声之城》《摘星台的琴》），小说正文已有 6 章，第四至第六章尚未改编为互动章节，对应章节商品也保持 `draft`。

### 8.1 排期建议（不承诺具体上线时间）

| 原则 | 做法 |
|---|---|
| 以章为单位小步交付 | 每章按「剧情骨架 → 节点 / 选项 / 条件 / 效果 → 美术资产 → 发布校验 → 冒烟」推进，一章达标再开下一章 |
| 一次只上架一章付费内容 | 每上架一个新付费章节，先观察一个完整窗口（建议 4 周，待确认）的漏斗与退款，再决定下一章是否付费 |
| 改编与美术并行但不同步上架 | 美术资产先登记并达到 `approved` / `published`，避免发布校验被资产卡住 |
| 免费与付费节奏 | 保留免费可玩章节作为入口（激活漏斗前半段），付费章节放在后续内容 |
| 产能与 SKU | 内容改编速度决定可售卖 SKU 的供给速度，也决定会员的续费理由；阶段 3 之前先把 1–2 章的改编流程跑顺并沉淀 checklist，再谈并行产能 |

### 8.2 单章验收清单（上架付费前逐项打勾）

- [ ] 章节已通过作者后台发布（`published`）：入口唯一、所有节点可达、无 `draft` / `pending_author` 节点、节点引用的资产均已登记且为 `approved` / `published`（发布接口已强制校验）。
- [ ] 人工完整通关：所有结局可达、无死路、无占位文本。
- [ ] `src/game/content/products.ts` 中对应章节商品 `status: 'published'`，`chapterCode` 与章节 code 一致，价格与文案已复核。
- [ ] 已执行 `npm run server:seed`，服务端 `commerce_products` 已上架（按 code 幂等 upsert）。
- [ ] 门禁冒烟：无权益账号在章节列表看到「需解锁 ¥X」；推进 / 读节点返回 403 `PAYWALL_REQUIRED`；购买（真实或沙盒）后 `access.state = granted` 且可正常推进。
- [ ] 若章节回滚为 `draft`，同步把商品改回 `draft` 并重新 seed，确保不售卖不存在的内容。

### 8.3 与内容产能相关的规模判断（待验证）

- 单章付费的前提是「付费章节数量 × 每章可持续游玩时长」撑得起会员权益；付费章节少于 2 章时，会员更多是支持性质（待验证）。
- 我们不承诺任何章节的具体上线时间；排期以验收清单是否全部通过为准。

## 9. 本轮新增：阶段 1–4 中「不需要外部授权」的部分（2026-12-31）

前四章描述的是底座与规划；本节记录**这一轮实际落地并验证**的部分。仍然**没有**部署后端、没有采购数据库与邮件、没有接入支付、没有上架任何付费章节。

### 9.1 阶段 1 · 数据先行

| 交付 | 说明 |
|---|---|
| 部署冒烟 `npm run server:smoke` | 11 项检查、失败即非零退出；含「前端模式标记」强校验（`SMOKE_EXPECT_API_MODE`），专治「忘记设 `VITE_GAME_API_MODE=http` 导致站点静默退回 local」 |
| 构建模式标记 | `<meta name="qf-api-mode" content="local\|http">` 写入首页，运维与冒烟都能一眼确认 |
| 部署产物验证 | 在隔离副本上跑通 `deploy/build.sh`（前端构建 + esbuild 打包 + 产物自检）；生产启动缺 `DATABASE_URL` 时按预期 fail-closed |

**仍需授权才能做**：采购数据库与邮件、部署后端、把前端切到 http 模式。

### 9.2 阶段 2 · 首个付费内容

| 交付 | 说明 |
|---|---|
| 上架前置校验 `npm run server:preflight -- <章节>` | 只读；阻断项覆盖：章节可玩、入口唯一、节点全部可达、无未审核节点、引用资产均已过审、结局完整、商品存在且唯一 / 价格合法 / 状态符合预期；提醒项覆盖「是否还剩免费章节」「存量玩家进度与存档」 |
| 章节更新邮件提醒 | 账号可订阅 / 退订（`GET/POST /api/game/me/notify*`），管理员群发（`POST /api/game/admin/notify`），逐个发送失败不中断、结果入 `notify_campaigns` 与审计 |

**仍需授权 / 内容侧**：改编完成一章并通过验收、把商品改 `published` 后重新 seed。

### 9.3 阶段 3 · 会员与留存

指标接口新增（向后兼容）：`retention.cohorts`（D1/D3/D7 队列留存）、`retention.checkinStreak`、`membership`（有效会员 / 新开 / 续费 / 7 天内到期 / 退款作废 / 按商品）、`conversion`（付费墙→下单、下单→支付、激活率）。会员与章节商品仍为 `draft`，因此这些指标上线后先是「有数据、没收入」，用来判断留存而不是营收。

### 9.4 阶段 4 · 规模化

| 交付 | 说明 |
|---|---|
| 渠道归因 | 首次触点 `utm_source/medium/campaign`，随 `page_view` / `chapter_start` / `checkout_start` / `purchase_success` 上报；不写 Cookie、丢弃形似邮箱 / 手机号的值 |
| 分享 | 结局页分享按钮（Web Share → 剪贴板 → 降级），上报 `share` 事件 |
| 补齐埋点 | `skill_upgrade` 事件补上调用点（此前只有常量） |

**仍需外部投入**：内容排期、渠道投放预算与素材。

### 9.5 本轮验证

- 全量测试、构建与服务端类型检查均通过（数字以本轮最终一次运行为准，见 §3.4 的更新）。
- 新增 / 扩展的测试：冒烟（4 例）、上架前置校验（9 例）、指标扩展（11 例）、邮件提醒（4 例）、归因与分享（24 例，含既有前端用例）。

## 10. 数据库选型变更：不采购托管服务，改自建开源 PostgreSQL

原计划是采购托管 PostgreSQL（见 `docs/db-vendor-comparison.md`）。现改为**自建开源 PostgreSQL**：

- PostgreSQL 本身开源，不换引擎（现有 schema 大量依赖 PostgreSQL 特性，换引擎等于重写数据层）；
- 提供 `deploy/postgres/docker-compose.yml` + `env.example` + README：一条命令起库，密码未设置直接失败，默认只绑 `127.0.0.1`；
- 生产默认必须加密连接；同机 / 同私有网络时用 `DATABASE_PRIVATE_NETWORK=1` 显式放行明文（未声明则启动失败）；
- 已在 PostgreSQL 16.16 上实测：迁移、回滚、种子、生产启动与冒烟全部通过（记录见 [deploy/ops-runbook.md](../deploy/ops-runbook.md) §12.2）。

**因此阶段 1 的外部采购项从「数据库 + 邮件」缩减为「邮件服务 + 一台能跑容器的机器」**；数据库成本从订阅制变为机器与运维成本。
备份、PITR、升级与多实例扩展的责任随之落到自己身上（README §4–§5），这是自建的真实代价，需要排进运维。
