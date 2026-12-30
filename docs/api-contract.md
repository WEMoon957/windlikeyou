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

