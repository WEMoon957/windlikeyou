# 《枫国纪事》互动游戏平台 · API 契约（Phase 2）

| 项目 | 内容 |
|---|---|
| 文档版本 | v2.1 |
| 阶段 | Phase 2（真实后端已实现，线上仍为 local 模式，未部署） |
| 代码位置 | 契约类型 `src/game/api/contract.ts`；本地实现 `src/game/api/localGameApi.ts`；HTTP 实现 `src/game/api/httpGameApi.ts`；后端 `server/src/modules/*` |
| 实现选择 | `src/game/api/index.ts`：`VITE_GAME_API_MODE` 默认 `local`（线上不回归），设为 `http` 时走真实后端；跨源部署再设 `VITE_GAME_API_BASE` |

## 1. 约定

**鉴权与用户隔离**

- 会话由服务端签发，HttpOnly Cookie 承载（`qf_game_session`），前端不持有令牌；服务端同时支持 `Authorization: Bearer <令牌>`（独立 API 备用方案）。
- 会话 Cookie 的 `SameSite` / `Secure` 由环境变量决定：`SESSION_COOKIE_SAME_SITE`（`lax` / `strict` / `none`）与 `SESSION_COOKIE_SECURE`（`auto` / `always` / `never`）。`none` 模式自动附带 `Secure`，且与 `SESSION_COOKIE_SECURE=never` 互斥（配置即启动失败）。
- 独立 API 备用方案的第二道兜底：设 `SESSION_TOKEN_IN_BODY=1` 时，会话/登录/注册/绑定接口会在响应体里附带 `token` 字段；前端把它存进 `sessionStorage` 并改用 `Authorization: Bearer`。令牌进入响应体后即可被脚本读取，因此该开关默认关闭。
- 游客首次进入由 `POST /api/game/session` 签发游客主体；可原地升级为账号（同一 `user_id`，云端游客数据保留）。
- 账号 = 邮箱 + 密码 + 邮箱验证码；验证码 15 分钟有效、60 秒内不重复发送、错误 5 次即失效。
- `user_id` 一律由服务端从会话注入，**禁止前端传入**：请求体出现身份字段、出现状态字段（`variables` / `collectedClueIds` 等）一律 `VALIDATION_FAILED`。
- 玩家数据访问统一经 `forUser(tx, userId)`：会话用户固定占用 `$1` 并由服务端注入，SQL 未以 `$1` 约束用户时直接抛错。

**内容状态与发布规则**

- 内容状态：`draft` / `pending_author` / `approved` / `published`；读取接口只返回 `published` 且未软删除的条目。
- 待作者确认的设定以 `pending_author` 占位，只暴露标题。
- 章节按版本发布：推进与存档都绑定「章节 + 版本」，版本落后返回 `STALE_CONTENT_VERSION`。

**幂等**

- 写接口必须带 `Idempotency-Key`：同键同请求体重放返回首次结果（响应头 `X-Idempotent-Replay: true`），同键不同请求体返回 `IDEMPOTENCY_CONFLICT`。
- 线索、关系、结局、章节完成在服务端同一事务内发放与写入；已发放的不会重复发放。

**错误**

- 统一结构：`{ error: { code, message, details?, retryable } }`；前端 `GameApiError` 保留 `code` / `status` / `details` / `retryable`。

## 2. 端点

| 方法 | 路径 | 对应 `GameApi` | 说明 |
|---|---|---|---|
| POST | `/api/game/session` | `getSession()` | 取得或创建游客会话 |
| POST | `/api/game/auth/code` | `sendVerificationCode(email, purpose)` | 发送邮箱验证码（`register` / `bind`） |
| POST | `/api/game/auth/register` | `register(email, password, code)` | 注册并登录 |
| POST | `/api/game/auth/login` | `login(email, password)` | 登录（不区分账号是否存在） |
| POST | `/api/game/auth/logout` | `logout()` | 撤销当前会话 |
| POST | `/api/game/session/bind` | `bind(email, password, code)` | 游客原地升级为账号（需幂等键） |
| POST | `/api/game/auth/password-reset/request` | — | 申请重置密码（恒返回受理成功） |
| POST | `/api/game/auth/password-reset/confirm` | — | 验证码 + 新密码重置，撤销全部会话 |
| GET | `/api/game/me/profile` | `getProfile()` | 玩家档案与统计 |
| GET | `/api/game/chapters` | `listChapters()` | 章节目录（仅已发布，短缓存 + ETag） |
| GET | `/api/game/scenes` | `listScenes()` | 场景列表（仅已发布） |
| GET | `/api/game/characters` | `listCharacters()` | 角色图鉴 |
| GET | `/api/game/clues` | `listClues()` | 线索档案（仅已发布） |
| GET | `/api/game/endings` | `listEndings()` | 结局配置（仅已发布） |
| GET | `/api/game/skills` | `listSkills()` | 技能目录与等级曲线（仅已发布） |
| GET | `/api/game/pending-placeholders` | `listPendingPlaceholders()` | 待作者确认的设定占位（仅标题） |
| GET | `/api/game/content/version` | `getContentVersion()` | 内容版本指纹（失效本地缓存用） |
| GET | `/api/game/me/clues` | `listMyClues()` | 服务端已发放的线索 id |
| GET | `/api/game/me/endings` | `listMyEndings()` | 玩家已解锁的结局 id，**只读** |
| GET | `/api/game/me/skills` | `listMySkills()` | 玩家已获得的技能与有效数值 |
| GET | `/api/game/me/resources` | `listSkillResources()` | 升级资源余额 |
| POST | `/api/game/me/skills/{id}/upgrade` | `upgradeSkill(skillId)` | 消耗资源升级技能（需幂等键） |
| GET | `/api/game/me/relationships` | `getRelationships()` | 人物关系当前值，**只读** |
| GET | `/api/game/me/saves` | `listSaves()` | 存档槽位列表 |
| PUT | `/api/game/me/saves/{slot}` | `createSave(slot, name?, overwrite?)` | 新建存档；覆盖必须显式 `overwrite: true` |
| POST | `/api/game/me/saves/{slot}/load` | `loadSave(slot)` | 读取存档并恢复档案（写入事件记录） |
| DELETE | `/api/game/me/saves/{slot}` | `deleteSave(slot)` | 删除存档（连同历史版本） |
| POST | `/api/game/me/advance` | `advance(input)` | 会话推进：条件求值、效果应用、发放线索与关系 |
| GET | `/api/game/chapters/{id}/nodes` | `listNodes(chapterId)` | 章节节点与每个出口当前是否可用 |
| POST | `/api/game/me/migration/preview` | `previewMigration(payload)` | 本地数据迁移预览（不写库） |
| POST | `/api/game/me/migration/commit` | `commitMigration(input)` | 提交迁移（单事务，默认不覆盖云端存档） |
| GET | `/api/game/me/migration/{id}` | `getMigration(id)` | 迁移记录状态 |
| DELETE | `/api/game/me` | `resetAll(password?)` | 注销并清除当前主体数据（账号需校验密码） |
| — | — | `collectClue(clueId)` | **仅 local 模式**；HTTP 模式线索只由推进事件发放 |
| — | — | `bindAccount(email)` | **仅 local 模式**的占位流程 |

`/health`（进程存活）与 `/api/health`（含数据库探测）用于平台健康检查；`/api/game/dev/outbox` 仅非生产且 `MAIL_PROVIDER=log` 时可用。

## 3. 数据对象

```ts
type ContentStatus = 'draft' | 'pending_author' | 'approved' | 'published'
type Scalar = string | number | boolean

interface GuestSession { guestId: string; createdAt: string; account: null | { accountId: string; maskedEmail: string }; token?: string }

interface PlayerProfile {
  guestId: string
  currentChapterId: string | null
  currentNodeId: string | null
  variables: Record<string, Scalar>
  collectedClueIds: string[]
  stats: { cluesCollected: number; endingsUnlocked: number; chaptersCompleted: number }
  updatedAt: string
}

interface ChapterSummary { id; number; title; sourceChapterId; cover; coverAlt; status; version; playable; note; summary }
interface SceneSummary   { id; name; image; imageAlt; description; status; investigable; note }
interface ClueSummary    { id; title; summary; source; sceneId; relatedCharacterIds; status }
interface EndingSummary  { id; title; kind; description; status }
interface RelationshipState { characterId; kind; value }   // 只读，仅服务端事件可写
interface SaveSlot { slot; name; chapterId; chapterVersion; nodeId; variables; collectedClueIds; createdAt; updatedAt }
interface LoadedSave extends SaveSlot { contentUpdated?: boolean; cluesSkipped?: number }

// 技能：内容（公开目录）与玩家状态
interface SkillLevelView { level; damage; heal; cooldown; cost }   // cost = 升到该等级消耗的资源
interface SkillSummary { id; name; description; characterId; kind; resourceCode; unlockHint; maxLevel; levels: SkillLevelView[] }
interface PlayerSkill { skillId; name; description; characterId; kind; level; maxLevel; damage; heal; cooldown; nextCost; canUpgrade; unlockedAt }
interface SkillResource { code; amount }
interface SkillUpgradeResult { idempotent: boolean; skill: PlayerSkill; resources: SkillResource[] }

// 推进：客户端只提交「当前节点 + 动作」
interface AdvanceInput { chapterId: string; chapterVersion: number; nodeId: string; action: { type: 'choice' | 'continue' | 'interact'; targetId?: string } }
interface NodeView { id; type; speaker; sceneId; text; choices: { id; kind; label; available }[] }
interface AdvanceResult { eventId; idempotent; node: NodeView; state; events: EngineEvent[]; chapterCompleted: boolean; ending: EndingSummary | null }

// 迁移：只包含 qf-game:* 的白名单字段
interface LocalMigrationPayload {
  sourceGuestId: string
  profile: { collectedClueIds; variables; currentChapterId; currentNodeId }
  saves: { slot; name; chapterId; nodeId; variables; collectedClueIds }[]
  /** 本地已获得的技能与等级：云端只升不降，等级按技能最高等级封顶 */
  skills: { skillId: string; level: number }[]
  /** 本地升级资源余额：云端取较大值，不累加 */
  resources: { code: string; amount: number }[]
}
```

完整定义见 `src/game/api/contract.ts`；错误码见 `server/src/errors.ts`。

## 4. 本地 Mock 的实现映射（local 模式，线上默认）

| 数据 | 存储键 | 说明 |
|---|---|---|
| 游客 ID | `qf-game:guest-id` | 首次进入时生成 |
| 会话创建时间 | `qf-game:guest-created-at` | — |
| 玩家档案 | `qf-game:{guestId}:profile` | 含已收录线索与统计 |
| 存档槽位 | `qf-game:{guestId}:saves` | 槽位 1–3 |
| 已获技能 | `qf-game:{guestId}:skills` | 技能 code → 等级与解锁时间 |
| 升级资源 | `qf-game:{guestId}:resources` | 资源 code → 余额 |

- 游戏数据统一使用 `qf-game:*` 前缀，**不读写既有站点的 `qf-rk:*` 键**（信件、阅读偏好、阅读进度）。
- `resetAll()` 只清理 `qf-game:*`；HTTP 模式下迁移向导同样只读取 `qf-game:*`（`src/game/api/localMigration.ts`）。

## 5. 与 Gate 0 文档的偏差（以代码为准）

- 内容 `id` 即 `code`（`game-1`、`scene-ruyi`、`clue-*`、人物 code）。
- `users` 直接存 `email` / `password_hash`，用 `lower(email)` 唯一索引，不使用 `citext`。
- `getSession` 为 `POST /api/game/session`。
- 新增错误码：`CONDITION_NOT_MET`、`SAVE_NODE_MISSING`、`EMAIL_IN_USE`、`INVALID_CREDENTIALS`、`INVALID_CODE`、`IDEMPOTENCY_KEY_REQUIRED`。
- 迁移提交请求体必须携带 `payload`：预览不写库，提交时重新校验并校验迁移幂等键。
- `DELETE /me` 以终态一致实现幂等，不要求幂等键；账号注销必须校验密码。
- 不提供线索收录端点：线索只由推进事件发放（前端在 HTTP 模式置灰收录按钮）。
- 管理端接口：作者内容管理与资产登记接口已在 Phase 2 实现（见 §7）；审计表 `admin_audit_logs` 已建表并由触发器保证只追加。

## 6. 后端落地备注

- 部署形态：FunctionWeb（Node.js 20 单进程，监听 `0.0.0.0:$PORT`）；适配脚本与执行配置见 `deploy/`，运维与备份预案见 `deploy/ops-runbook.md`。
- 数据库：外部托管 PostgreSQL；平台不提供托管数据库，也不支持部署期迁移，迁移与内容种子由独立脚本执行。
- 密钥：只能通过运行时环境变量注入（文档未提供独立密钥管理服务），不得写入仓库、产物或前端。
- 运行时文件系统仅 `TMPDIR` 可写且不持久，存档与缓存必须放外部存储。
- 函数能否向任意外部主机/端口出网（数据库 5432）尚未验证；若不满足，按 `deploy/ops-runbook.md` §8 启用独立 API 备用方案。
- 独立 API 备用方案需要跨源访问：服务端对 `ALLOWED_ORIGINS` 白名单来源下发 CORS 头并允许携带会话 Cookie（`server/src/middleware/cors.ts`），白名单为空时不做跨源放行。
- 跨源部署的 Cookie 与令牌两条路都已实现：`SESSION_COOKIE_SAME_SITE=none` 解决 Cookie 被拒收，`SESSION_TOKEN_IN_BODY=1` 解决浏览器彻底不允许带凭据的情况（前端改走 `Authorization: Bearer`）。

## 7. 剧情引擎与资产接口（Phase 2 追加）

### 7.1 数据结构（数据驱动，剧情与程序分离）

`Story → Chapter → Scene → Node → Choice → Condition → Effect`，前端共享定义见 `src/game/content/story/types.ts`，迁移见 `server/migrations/0002_story_visual.sql`：

- `story_nodes.origin`：`canon`（正史，改写自已发布正文）/ `original`（游戏原创分支）；
- `story_nodes.status`：`draft | pending_author | approved | published | retired`（**未公开设定一律 `pending_author`，不得编造**）；
- `story_nodes.visual`：`jsonb`，只存 `assetId`（背景、插画、人物立绘及位置/说话者），不存文件路径；
- `story_conditions.owner_type` 扩展出 `chapter`（章节解锁条件）与 `skill`（技能解锁条件，见 §9）。

### 7.2 读取接口的字段扩展

- `NodeView` 增加 `speakerName`、`entry`、`origin`、`visual`、`endingId`（结局节点自身解锁的结局 id；推进时结局由 `ending` 事件给出，续玩直接落在结局节点时前端据此还原结局卡片）；`NodeChoice` 增加 `target`；
- `ChapterSummary` 增加 `coverAssetId` 与 `unlocked`（章节解锁条件由服务端求值，无玩家上下文时为 `true`）；
- `GET /api/game/assets`：只返回 `approved` / `published` 资产，字段与前端 `GameAsset` 一致。

### 7.3 作者接口（需 `author` / `admin` 角色）

- 资产：`POST /api/game/author/assets`（登记）、`PUT /api/game/author/assets/:assetId`（替换，版本 +1 并保留历史）、`POST /api/game/author/assets/:assetId/status`（状态流转）、`GET .../references`、`GET /api/game/author/assets/unused`、`GET /api/game/author/assets/missing`；
- 内容：`GET /api/game/author/chapters`、`PUT /api/game/author/chapters/:code`、`POST /api/game/author/chapters/:code/nodes`、`DELETE /api/game/author/chapters/:code/nodes/:nodeCode`、`POST /api/game/author/chapters/:code/publish`（图校验通过后发布新版本）、`POST /api/game/author/chapters/:code/status`；
- 全部写操作写审计日志；发布时校验：入口唯一、出口在本章、节点全部可达、不得存在 `draft`/`pending_author` 节点、节点引用的资产必须已登记且为 `approved`/`published`。

### 7.4 新增错误码

`CHAPTER_LOCKED`（403，章节解锁条件未满足）、`NODE_REFERENCED`（409）、`ASSET_ALREADY_EXISTS`（409）、`INVALID_STATUS_TRANSITION`（400）、`PUBLISH_REJECTED`（422）。

### 7.5 种子

`server/scripts/seed.ts`（可加 `--pglite`）写入目录内容、剧情章节（节点/选项/条件/效果/结局插画/章节封面）、资产清单（`src/game/assets/manifest.json`）与历史大事件（`src/data/historicalEvents.ts`），按 code / asset_id 幂等 upsert。

## 8. 历史大事件接口（公开只读，v2.1 追加）

迁移见 `server/migrations/0003_historical_events.sql`（表）与 `server/migrations/0004_historical_event_media.sql`（卷首插画三列）；`0005_p0_integrity_fixes.sql` 修复迁移记录幂等作用域（按用户唯一）并移除审计表到 `users` 的外键（审计保留 actor UUID 快照）。回滚脚本在 `server/migrations/down/` 下同名 `.down.sql`；`npm run server:rollback [-- --version <最新迁移文件名>]` 只允许回滚最新一个已应用迁移，当前需先回滚 0005 再回滚 0004/0003。

表 `historical_events` 以 `code` 为对外稳定 id（即接口里的 `id`），`event_date` 为 `date`（无时区），接口一律以 `to_char(event_date, 'YYYY-MM-DD')` 的纯日期字符串返回，避免时区换算导致日期错位。软删除沿用 `deleted_at`。

| 方法 | 路径 | 说明 |
|---|---|---|
| GET | `/api/game/history/events` | 已发布历史事件列表（不含长正文），`ORDER BY event_date DESC, code ASC`；匿名可访问，短缓存 + ETag |
| GET | `/api/game/history/events/{id}` | 已发布事件详情与 `relatedEvents`；草稿、软删除与不存在的条目统一 404 `NOT_FOUND`（响应完全一致） |

- 匿名可访问；**不提供任何写接口**（作者后台本次不开放，前端不持有任何管理权限）。
- 列表与详情都只返回 `status = 'published'` 且未软删除的条目；`relatedEvents` 与 `relatedEventIds` 只包含已发布且存在的关联条目（按声明顺序，去重、排除自身），草稿、软删除与缺失项不泄露。
- 数据对象（与 `src/history/types.ts` 一致）：

```ts
type HistoricalEventStatus = 'draft' | 'published'
type HistoricalEventPhase = 'occurred' | 'ongoing' | 'upcoming'
interface HistoricalEventCharacter { id: string; name: string }   // id 对应人物志，name 为入册快照
interface HistoricalEventSummary { id; title; eventDate; category; importance; summary; image?; imageAlt?; relatedCharacters; status; eventStatus; updatedAt }
interface RelatedHistoricalEvent { id; title; eventDate; category; importance }
interface HistoricalEventDetail extends HistoricalEventSummary {
  content; historicalSignificance; imageCaption?; relatedEventIds; createdAt; relatedEvents: RelatedHistoricalEvent[]
}
```

- 分类与级别是数据驱动编码（`src/history/catalog.ts`：`royal` 皇室大事 / `national` 国家大事 / `personage` 人物纪事 / `ceremony` 庆典仪式 / `war_peace` 战争与和平 / `diplomacy` 外交事件 / `culture` 文化事件 / `world` 世界纪事；级别 `national_major` 国家级重大事件 / `national` / `court` / `record`）。数据库只存编码、不设枚举约束，新增门类无需迁移；中文标签由前端目录映射，未登记编码原样显示。
- 卷首插画：`image` 是相对站点根目录的站内路径（不存外链），`imageAlt` 为替代文本，`imageCaption` 为题注（仅详情）。无图条目不带这三个键；有图时 `image` 与 `imageAlt` 必同时出现——数据库 CHECK 约束与种子校验都保证「有图必有替代文本，无图不得残留题注」。
- 首条事件：`milinna-palace-move`「芈琳娜乔迁新皇宫」，2026-12-23，`royal`，`national_major`，`relatedCharacters: [{ id: 'mi-linna', name: '芈琳娜' }]`，`published`，`occurred`，`image: 'images/history/milinna-palace-move.webp'`。
- 种子幂等：`seedContent` 按 `code` upsert，仅在字段确有变化时更新 `updated_at`；重复执行不会新增行、不会改动 `created_at` 或行 id。
- 前端 `HistoryApi`（`src/history/api/contract.ts`）：`listEvents()` / `getEvent(id)`。local 实现读取 `src/data/historicalEvents.ts` 并同样过滤 `draft`；http 实现请求上述只读端点。`VITE_HISTORY_API_MODE` 未设置时跟随 `VITE_GAME_API_MODE`，`VITE_HISTORY_API_BASE` 未设置时跟随 `VITE_GAME_API_BASE`。
## 9. 技能系统（v2.2 追加）

迁移见 `server/migrations/0008_skills.sql`（回滚脚本 `server/migrations/down/0008_skills.down.sql`）。技能内容来自前端 `src/game/content/skills.ts`，由 `server/scripts/seed.ts` 按 code 幂等 upsert，与线索 / 章节同一条种子链路。

### 9.1 数据结构

| 表 | 作用 |
|---|---|
| `story_skills` | 技能内容：名称、归属人物、类型、消耗资源、解锁提示、与角色数值联动的系数（`power_variable` + 伤害 / 治疗权重） |
| `story_skill_levels` | 等级曲线：每个等级一行，`damage` / `heal` / `cooldown` 与升到该等级所需 `cost` |
| `player_skills` | 玩家已获得的技能与等级（`UNIQUE (user_id, skill_id)` 保证不重复发放） |
| `player_resources` | 升级资源余额（`insight` 心得），条件更新保证不会被扣成负数 |

- 技能解锁条件复用 `story_conditions`（`owner_type = 'skill'`），与剧情条件同一套求值；没有解锁条件的技能只能由剧情效果显式解锁。
- 剧情条件新增 `has_skill`（subject 为技能 code）；剧情效果新增 `unlock_skill`（关键剧情节点解锁）与 `grant_resource`（发放升级资源）。

### 9.2 获得与升级

- **获得**：每次推进剧情后，服务端重新求值全部已发布技能的解锁条件，命中且玩家尚未拥有的技能写入 `player_skills`（1 级）并产出 `skill_unlocked` 事件；剧情效果 `unlock_skill` 同样生效。三类来源：完成特定任务（章节完成 / 线索 / 剧情变量）、关键剧情节点（效果显式解锁）、剧情标记达标（变量条件，如击败敌人的标记位）。
- **升级**：`POST /api/game/me/skills/{id}/upgrade` 需 `Idempotency-Key`；服务端锁住玩家技能行，校验已获得、未满级、资源充足后扣资源并提升等级。客户端**不能**传等级或费用，多余字段一律 `VALIDATION_FAILED`。
- **幂等**：同键重放返回首次结果（`X-Idempotent-Replay: true`），不会重复扣费。

### 9.3 与角色数值体系的联动

技能有效数值 = 等级基础值 + 角色数值 × 系数：

```
伤害 = 等级伤害 + floor(角色数值 × 伤害权重)
治疗 = 等级治疗 + floor(角色数值 × 治疗权重)
冷却 = 等级冷却
```

- 角色数值取自玩家变量（如 `ruokui_trust` 若葵的信任、`resolve` 主角的决心），由剧情选项累积。
- 派生值写回玩家变量：`skill_{code}_damage` / `_heal` / `_cooldown` / `_level`（`player_variables.key` 只允许小写字母、数字与下划线）。剧情条件因此可以直接读取技能数值，实现「升级 → 数值变化 → 剧情分支」的闭环。
- 数值公式在前端 `src/game/engine/skills.ts` 与服务端 `server/src/modules/skills/values.ts` 各实现一份，语义一致，由 `server/tests/skills.test.ts` 的对照用例保证不漂移。

### 9.4 技能在对决中的使用

对决（`src/game/battle/**`）把技能作为**强化招式**：按类型归入三招克制体系（攻伐→抢攻、疗愈/守御→格挡、辅助→破防），结算仍按该招式判定胜负——

- 赢下交手：在招式伤害之外追加技能伤害；
- 无论胜负：恢复技能治疗量（不超过气血上限）；
- 用完进入冷却：技能面板上的 `cooldown` 回合内不可再用。

技能数值（伤害 / 治疗 / 冷却）直接取自 `listMySkills()`，即等级基础值 + 角色数值联动后的结果，因此升级技能会立刻反映到对决里。不带技能的对决行为与数值完全不变（`createBattleState` 的技能参数可选）。

治疗只在扛下这一击之后生效——被击倒就是被击倒，技能不能把人拉起来。

平衡护栏（`src/game/battle/__tests__/skills.test.ts`）：照预告克制的打法在默认 100 气血对决里，基础胜率约 0.79，1 级技能约 0.86，三个技能满级且角色数值拉满时接近上限但仍非必胜。剧情接入对决节点时，对手气血与回合上限应按当时玩家的技能强度设定。

### 9.5 新增错误码

`SKILL_NOT_FOUND`（404，技能不存在或未发布）、`SKILL_NOT_OWNED`（409，尚未获得）、`SKILL_MAX_LEVEL`（409，已满级）、`INSUFFICIENT_RESOURCE`（409，资源不足）。

## 10. 商业化、签到、埋点与指标（v2.3 追加）

迁移见 `server/migrations/0009_commerce.sql`（回滚脚本 `server/migrations/down/0009_commerce.down.sql`）；当前最新迁移为 0009，`npm run server:rollback -- --version 0009_commerce.sql` 回滚后才能继续回滚 0008 / 0007 等更早迁移。

| 表 | 作用 |
|---|---|
| `commerce_products` | 商品：`code` / `kind`（`chapter` / `membership` / `support`）/ `title` / `description` / `price_cents` / `currency` / `chapter_code` / `duration_days` / `status` / `sort_order`；同一章节最多一个在售商品（唯一索引 `commerce_products_chapter_key`） |
| `commerce_orders` | 订单：`status` = `created` / `paid` / `expired` / `cancelled`，`provider` = `none` / `sandbox` / `webhook`；创建后 30 分钟过期 |
| `payment_events` | 支付回调事件，`UNIQUE (provider, event_id)` 做重放保护（重放时校验订单号与报文指纹） |
| `player_entitlement_grants` | 玩家权益发放流水：`user_id` / `order_id`（兑换码来源为 `NULL`）/ `source`（`order` / `redeem`）/ `kind`（`chapter` / `membership` / `supporter`）/ `code` / `days` / `granted_at` / `revoked_at`；一笔订单最多一条流水（部分唯一索引 `player_entitlement_grants_order_key`，`WHERE order_id IS NOT NULL`） |
| `player_entitlements` | 玩家当前有效权益：`chapter` / `membership` / `supporter`；由「剩余有效流水」重算得出（不再是最后一次发放的覆盖）；会员有 `expires_at`；`UNIQUE (user_id, kind, code)` |
| `redeem_codes` / `redeem_redemptions` | 兑换码（库内只存哈希）与兑换记录；`UNIQUE (code_id, user_id)` 同一用户同一码只能兑换一次 |
| `player_checkins` | 每日签到，`UNIQUE (user_id, checkin_date)` |
| `telemetry_events` | 埋点：`visitor_hash`（加盐 IP 哈希）、`user_id`（可空）、`event_name`、`chapter_code`、`props`、`client_ts` |

`admin_audit_logs.action` 约束新增 `create_redeem_code`、`grant_entitlement`。

### 10.1 端点

| 方法 | 路径 | 鉴权 | 说明 |
|---|---|---|---|
| GET | `/api/game/commerce/catalog` | 匿名 | 已发布商品目录（沙盒模式含未上架商品）；带会话时 `no-store`，匿名请求短缓存 + ETag；按 IP 限流 120 次/分钟 |
| GET | `/api/game/me/entitlements` | 会话 | 当前权益：单章解锁列表、会员到期时间、支持者标记；已过期的会员不返回（等价未开通）；按用户限流 120 次/分钟 |
| GET | `/api/game/me/orders?limit=` | 会话 | 最近订单，返回 `{ orders: OrderSummary[] }`；`limit` 缺省 20，服务端取整并夹到 1–50（非整数不再 500）；按用户限流 120 次/分钟 |
| POST | `/api/game/me/orders` | 会话 + `Idempotency-Key` | 下单，请求体 `{ productCode }`（strict，多余字段 `VALIDATION_FAILED`）；金额与币种取服务端商品目录；新建 201，幂等重放 200（`X-Idempotent-Replay: true`） |
| POST | `/api/game/me/orders/{id}/mock-pay` | 会话 + 沙盒 | 模拟支付，请求体为空对象；仅 `COMMERCE_SANDBOX=1` 可用，否则 503 `PAYMENT_UNAVAILABLE` |
| POST | `/api/game/me/redeem` | 会话 + `Idempotency-Key` | 兑换码兑换，请求体 `{ code }`；无效 404 `REDEEM_CODE_INVALID`，已使用 409 `REDEEM_CODE_USED` |
| POST | `/api/game/admin/redeem-codes` | `admin` 角色 | 签发兑换码，请求体 `{ productCode, count?, maxUses?, expiresInDays?, note? }`（`count` 1–50、`maxUses` 1–1000）；明文只返回一次；写审计 `create_redeem_code` |
| POST | `/api/game/payments/webhook` | 验签 | 支付回调（§10.3） |
| GET | `/api/game/me/checkin` | 会话 | 签到状态 |
| POST | `/api/game/me/checkin` | 会话 + `Idempotency-Key` | 签到并发放奖励（§10.4） |
| POST | `/api/game/telemetry` | 匿名 | 埋点批量上报（§10.5） |
| GET | `/api/game/admin/metrics?days=7` | **仅 `admin`** | 运营指标（§10.6）；作者角色不可读营收数据 |

限流（均为每分钟窗口）：`catalog` 按 IP 120 次；`/me/entitlements`、`/me/orders` 按用户 120 次；下单 / 模拟支付 / 兑换等写接口按用户 20 次。

### 10.2 章节门禁

- 存在**已发布**的章节商品（`commerce_products.kind = 'chapter'` 且 `status = 'published'`）时：玩家既没有该章的单章权益、也没有有效会员，则被拦下。
- `GET /api/game/chapters` 每章增加 `access: ChapterAccess`：`free`（没有章节商品）/ `granted`（有权益或会员有效）/ `locked`（需解锁，附 `productCode` / `priceCents` / `currency`）。
- `POST /api/game/me/advance` 与 `GET /api/game/chapters/{id}/nodes` 在 `locked` 时返回 403 `PAYWALL_REQUIRED`，`details` 含 `chapterId` / `productCode` / `priceCents` / `currency`。
- **没有章节商品即免费**（向后兼容）：当前已发布章节均无章节商品，现有玩法不受影响。
- 沙盒模式（仅非生产）下未发布商品同样参与门禁与购买，用于验证链路。

### 10.3 支付回调（`POST /api/game/payments/webhook`）

- 路由挂在 `express.json` / `originGuard` / `rejectIdentityFields` **之前**，用 `express.raw` 取原始字节（上限 256kb）；不依赖会话与来源校验，凭签名鉴权。
- 验签：`HMAC-SHA256(secret, "{x-payment-timestamp}.{rawBody}")`，`secret` 为 `PAYMENT_WEBHOOK_SECRET`（≥16 位，仅当 `PAYMENT_PROVIDER=webhook` 时启用，否则 503 `PAYMENT_UNAVAILABLE`）。
  - 请求头 `x-payment-timestamp`（Unix 秒）：与服务器时间差超出 `PAYMENT_WEBHOOK_TOLERANCE_SECONDS`（默认 300，30–3600）拒绝；
  - 请求头 `x-payment-signature`：hex，可带 `sha256=` 前缀；
  - 验签失败 401 `PAYMENT_SIGNATURE_INVALID`。
- 事件体（strict）：

```ts
interface PaymentEvent {
  eventId: string                                   // 4–128 位
  type: 'payment.succeeded' | 'payment.refunded'
  orderId: string                                   // 订单 UUID
  amountCents?: number                              // payment.succeeded 必填
  currency?: string                                 // 三位大写币种，payment.succeeded 必填
  providerRef?: string | null                       // 渠道流水号
}
```

- 处理规则：

| 情况 | 结果 |
|---|---|
| `payment.succeeded`，金额且币种与订单一致 | 订单置 `paid`、写发放流水并重算权益；响应 `{ received: true, replayed, status: 'paid' }` |
| 金额或币种与订单不一致（**重放路径同样校验**） | 409 `PAYMENT_AMOUNT_MISMATCH`，不入账 |
| 同 `eventId`（同 provider）重放，订单号与报文指纹均一致 | 不重复发放；响应 `{ received: true, replayed: true, ... }` |
| 同 `eventId` 重放但订单号或报文指纹不一致 | 409 `IDEMPOTENCY_CONFLICT`（不允许借重放换订单 / 换金额） |
| 订单已过期（`expired`）后收到成功回调 | 仍兑现权益（钱已收不白付） |
| 订单已关闭（`cancelled`）后收到成功回调 | 409 `ORDER_NOT_PAYABLE` |
| 订单已 `paid` 再收到成功回调 | 不重复发放（`alreadyPaid`） |
| 履约时商品已下架（`retired`） | 用不限状态商品查询，仍按订单兑现权益 |
| `payment.refunded` | 订单置 `cancelled`，把该订单的发放流水标记 `revoked_at` 并按剩余有效流水重算权益（见 §10.3.1）；响应 `{ received: true, replayed, status: 'cancelled' }` |
| `payment.refunded` 同 `eventId` 重放但订单号或报文指纹不一致 | 409 `IDEMPOTENCY_CONFLICT`；一致则不重复处理 |

#### 10.3.1 权益流水、会员时长与退款

- 权益行 `player_entitlements` 是「按剩余有效流水重算的结果」，发放流水 `player_entitlement_grants` 是来源；一笔订单最多一条流水（部分唯一索引），重复入账不会重复发放。
- 会员时长按流水时间顺序（`granted_at, id`）逐条累加：`到期时间 = max(当前到期时间, 本次发放时间) + days`。因此续费顺延、不覆盖更长的剩余时长；过期后重新购买从新发放时间起算。
- 退款只把该订单的流水标记 `revoked_at`，再重算受影响权益：**退新单不会动历史时长，退旧单才会缩短**；单章与支持者权益在仍有其他有效流水时保留，没有有效流水时删除。
- 会员过期后在 `GET /api/game/me/entitlements` 中返回 `membership: null`（等价于未开通）；章节门禁与签到翻倍也只认有效会员。
- 兑换码发放同样写流水（`source = 'redeem'`，`order_id = NULL`）。

### 10.4 每日签到

- 自然日按东八区（`Asia/Shanghai`）；`UNIQUE (user_id, checkin_date)` 保证同一天只发一次。
- 连续签到奖励 2 / 3 / 4 / 5（连续天数 +1，封顶 5）；会员有效期间翻倍。奖励以 `insight`（心得）发放到 `player_resources`，用于升级技能。
- `POST /api/game/me/checkin` 需 `Idempotency-Key`；同键重放返回首次结果；同一自然日重复提交不重复发放（`granted: false`）。
- 本地模式（`src/game/content/checkin.ts`）同样提供签到，不依赖服务端。

### 10.5 埋点上报（`POST /api/game/telemetry`）

- 匿名可写（游客也要能进漏斗），按 IP 限流 60 次/分钟；`TELEMETRY_ENABLED=0` 时直接返回 202 `{ accepted: 0, disabled: true }` 且不落库。
- 请求体（strict）：

```ts
interface TelemetryBatch {
  events: { name: string; ts?: string; chapterId?: string; props?: Record<string, string | number | boolean> }[]  // 1–50 条
}
```

- `props` 只接受标量（string ≤200 / 有限 number / boolean），不接受嵌套对象；**最多 20 个键**；键名命中黑名单 `^(e?mail|phone|tel|mobile|token|password|secret|user_?id|guest_?id|account_?id|session_?id|ip)$`（大小写不敏感，含下划线变体）则整批 400 `VALIDATION_FAILED`；请求体顶层身份字段还会被站点中间件 `rejectIdentityFields` 整单拒绝。
- 服务端用加盐 IP 哈希写入 `visitor_hash`，不存原始 IP；`user_id` 取自会话（可空）。成功返回 202 `{ accepted: number, disabled: false }`。
- 事件名约定（`src/lib/telemetry.ts` 的 `TELEMETRY_EVENTS`）：`page_view`、`chapter_start`、`chapter_complete`、`ending_unlocked`、`paywall_impression`、`paywall_click`、`checkout_start`、`purchase_success`、`redeem_success`、`checkin`、`skill_upgrade`、`share`。

### 10.6 运营指标（`GET /api/game/admin/metrics?days=7`）

**仅 `admin` 角色**（`requireAdmin`；作者不可读营收数据）；`days` 缺省 7，服务端夹到 1–90。返回：

```ts
interface Metrics {
  range: { days: number; from: string; to: string }
  visitors: { total: number; daily: { date: string; visitors: number }[] }
  events: { name: string; count: number; visitors: number }[]
  funnels: {
    activation: FunnelStep[]   // page_view → chapter_start → chapter_complete
    payment: FunnelStep[]      // paywall_impression → paywall_click → checkout_start → purchase_success
  }
  revenue: {
    paidOrders: number
    grossCents: number         // 单一币种时为总额；多币种混用时为 0，请看 byCurrency
    currency: string           // 单一币种时为该币种；多币种混用时为 MIXED；无订单时为 CNY
    byCurrency: { currency: string; orders: number; grossCents: number }[]
    byProduct: { productCode: string; title: string; currency: string; orders: number; grossCents: number }[]
  }
  retention: { checkins: number; checkinUsers: number; avgStreak: number }
}
interface FunnelStep { step: string; event: string; count: number; visitors: number; conversionFromPrevious: number | null }
```

- 访客按 `visitor_hash` 去重；`daily` 按东八区自然日分组；`conversionFromPrevious` 用去重访客数相除，首步或上一步为 0 时为 `null`。
- 营收只统计 `status = 'paid'` 且 `paid_at` 在窗口内的订单；按币种分组，多币种混用时 `currency = 'MIXED'` 且 `grossCents = 0`，不把不同币种直接相加。
- 签到留存的比较基准使用东八区日期（`checkin_date >= 起始东八区日期`）。
- `retention` 当前只统计签到，不是回访留存。

### 10.7 客户端数据对象（`src/game/api/contract.ts`）

```ts
type ProductKind = 'chapter' | 'membership' | 'support'
interface ProductSummary { code; kind; title; description; priceCents; currency; chapterId: string | null; durationDays: number | null; status: ContentStatus; sandboxOnly: boolean }
interface CatalogResult { sandbox: boolean; payment: 'none' | 'webhook'; products: ProductSummary[] }
interface Entitlements { membership: { active: boolean; expiresAt: string | null } | null; chapters: string[]; supporter: boolean }
interface OrderSummary { id; productCode; productTitle; productKind; amountCents; currency; status: 'created' | 'paid' | 'expired' | 'cancelled'; provider: 'none' | 'sandbox' | 'webhook'; createdAt; expiresAt; paidAt: string | null }
interface CheckoutInfo { mode: 'sandbox' | 'redirect' | 'manual'; payUrl: string | null }
interface CreateOrderResult { order: OrderSummary; checkout: CheckoutInfo }
interface MockPayResult { order: OrderSummary; entitlements: Entitlements; alreadyPaid: boolean }
interface RedeemResult { productCode: string; entitlements: Entitlements }
interface CheckinStatus { date: string; checkedToday: boolean; streak: number; nextReward: { code: string; amount: number }; lastCheckinDate: string | null }
interface CheckinResult extends CheckinStatus { granted: boolean; resources: SkillResource[] }
interface ChapterAccess { state: 'free' | 'granted' | 'locked'; productCode?: string; priceCents?: number; currency?: string }
```

- `checkout.mode`：`sandbox` = 站内模拟支付；`redirect` = 配置了 `PAYMENT_CHECKOUT_URL`（可含 `{orderId}` / `{amount}`（分）/ `{currency}` 占位符）；`manual` = 未配置收银台，由运营线下收款后回调。
- `GameApi` 相应扩展：`listProducts` / `getEntitlements` / `listOrders` / `createOrder` / `mockPayOrder` / `redeem` / `getCheckin` / `checkin`。本地模式仅 `VITE_COMMERCE_DEMO=1` 时提供未上架商品与模拟支付（界面标注「演示模式，不会产生真实扣费」）；**本地模式不提供真实支付与兑换码**。
- 本地模式与云端模式一致：**已过期的会员等价于未开通**（`membership` 返回 `null`）；支持者徽章只按 `entitlements.supporter` 展示（会员不隐含徽章）。
- HTTP 模式 `src/game/api/index.ts` 提供 `ensureSession()`：大厅 / 我的进度 / 会员中心在读取玩家数据前先确保会话存在，避免首屏读请求抢在会话 Cookie 之前返回 401。
- 会员中心页在本地模式显示「本地模式不提供真实支付，兑换码由服务端签发」并禁用购买与兑换按钮；只有云端模式（或演示模式）下才提示「支付渠道尚未接入，可先登记意向」。

### 10.8 配置（`server/src/config.ts`）

| 变量 | 取值 | 默认 | 说明 |
|---|---|---|---|
| `PAYMENT_PROVIDER` | `none` / `webhook` | `none` | `none` 时下单返回 503 `PAYMENT_UNAVAILABLE`（兑换码仍可用） |
| `PAYMENT_WEBHOOK_SECRET` | ≥16 位 | — | `PAYMENT_PROVIDER=webhook` 时必填，否则启动失败 |
| `PAYMENT_WEBHOOK_TOLERANCE_SECONDS` | 30–3600 | `300` | 回调时间戳容忍窗口（秒） |
| `PAYMENT_CHECKOUT_URL` | URL | — | 收银台地址模板 |
| `COMMERCE_SANDBOX` | `0` / `1` | `0` | 开放模拟支付与未上架商品可见；**生产环境设为 1 启动失败** |
| `TELEMETRY_ENABLED` | `0` / `1` | `1` | `0` 时埋点接口返回 202 且不落库 |

### 10.9 新增错误码

`PRODUCT_NOT_FOUND`（404，商品不存在或未上架）、`PAYMENT_UNAVAILABLE`（503，支付渠道未接入 / 模拟支付仅沙盒）、`PAYWALL_REQUIRED`（403，章节需解锁）、`ORDER_NOT_FOUND`（404）、`ORDER_NOT_PAYABLE`（409，订单已关闭无法支付）、`PAYMENT_SIGNATURE_INVALID`（401，回调验签失败）、`PAYMENT_AMOUNT_MISMATCH`（409，回调金额或币种与订单不一致）、`REDEEM_CODE_INVALID`（404）、`REDEEM_CODE_USED`（409）。另复用既有错误码 `IDEMPOTENCY_CONFLICT`（409，支付回调同 `eventId` 重放时订单号或报文指纹不一致亦返回此码）。


## 11. 更新提醒、运营脚本与构建标记（v2.4 追加）

### 11.1 章节更新邮件提醒（留存）

| 方法 | 路径 | 鉴权 | 说明 |
|---|---|---|---|
| GET | `/api/game/me/notify` | 会话 | 订阅状态 `{ supported, subscribed, subscribedAt, maskedEmail }`；游客 `supported=false`（没有邮箱）；邮箱只回显脱敏值 |
| POST | `/api/game/me/notify/subscribe` | 会话 + **账号** | 订阅（幂等；重复订阅不改动 `subscribedAt`）；游客 403 `FORBIDDEN` |
| POST | `/api/game/me/notify/unsubscribe` | 会话 + **账号** | 退订（幂等） |
| POST | `/api/game/admin/notify` | **仅 `admin`** | 群发更新提醒，请求体 `{ chapterCode?, subject, body }`（strict，`subject` ≤ 120、`body` ≤ 2000）；返回 `{ campaignId, recipients, sent, failed }` |

- 只发给「账号 + `status='active'` + 已订阅」的用户；逐个发送，**单个邮箱失败不影响其他人**，失败数如实记录。
- 每次群发写一条 `notify_campaigns`（章节 / 标题 / 正文 / 收件人数 / 成功 / 失败）与一条审计日志；邮件正文末尾固定附带退订提示。
- 订阅状态存在 `users.notify_opt_in` / `users.notify_subscribed_at`（0009 迁移内新增）；群发记录表 `notify_campaigns` 同样随 0009 回滚删除。
- 邮件通道沿用既有 `MAIL_PROVIDER`（生产必须为 `webhook`）；未采购邮件服务前，群发只会在开发环境写进内存发件箱。

### 11.2 部署与上架工具（脚本）

| 命令 | 作用 | 退出码 |
|---|---|---|
| `npm run server:smoke -- [baseUrl] [--json]` | 部署后冒烟：11 项检查（存活 / 数据库 / 首页 / 会话 / 商品目录 / 权益 / 章节含免费章节 / 下单 / 埋点 / 指标未授权访问 / **前端模式标记**），三态输出 | 任一「失败」→ 1；未知参数 → 2 |
| `npm run server:preflight -- <chapterCode> [--pglite [目录]] [--expect-status published\|draft] [--json]` | 付费章节上架前置校验（**只读**）：章节可玩、入口唯一、节点全部可达、无未审核节点、引用资产均已过审、结局完整、商品存在且唯一 / 价格合法 / 状态符合预期 | 存在阻断项 → 非 0 |

- 冒烟可用 `SMOKE_BASE_URL` 指定地址、`SMOKE_EXPECT_API_MODE=http|local` 强校验前端构建模式（不符即失败）。冒烟会写入一条 `page_view` 埋点（`props.smoke = '1'`），不打印任何凭证，会话 Cookie 只在内存中使用。
- 冒烟只走到「创建订单」为止，**不会发起任何支付**；支付未接入时 503 `PAYMENT_UNAVAILABLE` 记为「提示」而非失败。
- 前置校验的阻断项（blocker）与提醒项（warning）分开输出；`ok` 只由阻断项决定。校验不写库、不执行迁移。

### 11.3 前端构建模式标记

构建期由 `vite.config.ts` 插件把模式写进首页：`<meta name="qf-api-mode" content="local|http" />`。
忘记设 `VITE_GAME_API_MODE=http` 时站点会**静默**退回 local 模式（进度只存本机、埋点没有服务端可写），现在可以直接从首页 HTML 或冒烟脚本确认。

### 11.4 运营指标扩展（§10.6 的增量，字段与语义向后兼容）

| 字段 | 结构 | 口径 |
|---|---|---|
| `retention.cohorts` | `[{ date, size, d1, d3, d7 }]` | 按东八区首次出现日期分队列；`d1/d3/d7` 为第 1/3/7 天再次出现的访客比例（保留三位小数，未到期为 `null`）；回看窗口 30 天，更早出现过的访客视为老访客（性能取舍） |
| `retention.checkinStreak` | `{ '1', '2-3', '4-7', '8+' }` | 区间内按用户取最大连续签到天数后分桶 |
| `membership` | `{ activeMembers, newGrants, renewals, expiringIn7Days, revokedGrants, byProduct }` | 有效会员数、区间内新开 / 续费发放条数、7 天内到期数、被退款作废的发放条数、按商品聚合的发放条数与天数合计 |
| `conversion` | `{ paywallToCheckout, checkoutToPurchase, activationRate }` | 基于漏斗访客数；分母为 0 时为 `null` |
| `acquisition` | `[{ source, medium, visitors, paywallImpressions, purchases }]` | 按事件 `props` 的 `utm_source` / `utm_medium` 分组，缺失归 `(direct)` |

前端渠道归因（`src/lib/attribution.ts`）只在 `page_view` / `chapter_start` / `checkout_start` / `purchase_success` 上附带 `utm_source` / `utm_medium` / `utm_campaign` 三个键（首次触点，存在 `sessionStorage['qf-attribution:first-touch']`，不写 Cookie，值裁剪到 100 字符并丢弃形似邮箱 / 手机号的值）。
