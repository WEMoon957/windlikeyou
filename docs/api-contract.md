# 《枫国纪事》互动游戏平台 · API 契约（Phase 2）

| 项目 | 内容 |
|---|---|
| 文档版本 | v2.0 |
| 阶段 | Phase 2（真实后端已实现，线上仍为 local 模式，未部署） |
| 代码位置 | 契约类型 `src/game/api/contract.ts`；本地实现 `src/game/api/localGameApi.ts`；HTTP 实现 `src/game/api/httpGameApi.ts`；后端 `server/src/modules/*` |
| 实现选择 | `src/game/api/index.ts`：`VITE_GAME_API_MODE` 默认 `local`（线上不回归），设为 `http` 时走真实后端；跨源部署再设 `VITE_GAME_API_BASE` |

## 1. 约定

**鉴权与用户隔离**

- 会话由服务端签发，HttpOnly Cookie 承载（`qf_game_session`），前端不持有令牌；服务端同时支持 `Authorization: Bearer <令牌>`（独立 API 备用方案）。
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
| GET | `/api/game/pending-placeholders` | `listPendingPlaceholders()` | 待作者确认的设定占位（仅标题） |
| GET | `/api/game/content/version` | `getContentVersion()` | 内容版本指纹（失效本地缓存用） |
| GET | `/api/game/me/clues` | `listMyClues()` | 服务端已发放的线索 id |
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

interface GuestSession { guestId: string; createdAt: string; account: null | { accountId: string; maskedEmail: string } }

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

// 推进：客户端只提交「当前节点 + 动作」
interface AdvanceInput { chapterId: string; chapterVersion: number; nodeId: string; action: { type: 'choice' | 'continue' | 'interact'; targetId?: string } }
interface NodeView { id; type; speaker; sceneId; text; choices: { id; kind; label; available }[] }
interface AdvanceResult { eventId; idempotent; node: NodeView; state; events: EngineEvent[]; chapterCompleted: boolean; ending: EndingSummary | null }

// 迁移：只包含 qf-game:* 的白名单字段
interface LocalMigrationPayload { sourceGuestId: string; profile: { collectedClueIds; variables; currentChapterId; currentNodeId }; saves: { slot; name; chapterId; nodeId; variables; collectedClueIds }[] }
```

完整定义见 `src/game/api/contract.ts`；错误码见 `server/src/errors.ts`。

## 4. 本地 Mock 的实现映射（local 模式，线上默认）

| 数据 | 存储键 | 说明 |
|---|---|---|
| 游客 ID | `qf-game:guest-id` | 首次进入时生成 |
| 会话创建时间 | `qf-game:guest-created-at` | — |
| 玩家档案 | `qf-game:{guestId}:profile` | 含已收录线索与统计 |
| 存档槽位 | `qf-game:{guestId}:saves` | 槽位 1–3 |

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
- 管理端接口属 Phase 5，未实现；审计表 `admin_audit_logs` 已建表并由触发器保证只追加。

## 6. 后端落地备注

- 部署形态：FunctionWeb（Node.js 20 单进程，监听 `0.0.0.0:$PORT`）；适配脚本与执行配置见 `deploy/`，运维与备份预案见 `deploy/ops-runbook.md`。
- 数据库：外部托管 PostgreSQL；平台不提供托管数据库，也不支持部署期迁移，迁移与内容种子由独立脚本执行。
- 密钥：只能通过运行时环境变量注入（文档未提供独立密钥管理服务），不得写入仓库、产物或前端。
- 运行时文件系统仅 `TMPDIR` 可写且不持久，存档与缓存必须放外部存储。
- 函数能否向任意外部主机/端口出网（数据库 5432）尚未验证；若不满足，按 `deploy/ops-runbook.md` §8 启用独立 API 备用方案。
