import type { Character } from '../../data/characters'
import type { NodeVisual } from '../content/story/types'
import type { GameAsset } from '../assets/types'

/** 内容状态：仅 approved / published 可进入发布版本（开发方案 §7.7） */
export type ContentStatus = 'draft' | 'pending_author' | 'approved' | 'published'

export interface GuestSession {
  guestId: string
  createdAt: string
  /** 原型阶段恒为 null；后端落地后由服务端签发 */
  account: null | { accountId: string; maskedEmail: string }
  /**
   * 会话令牌：仅 HTTP 模式且服务端显式开启 SESSION_TOKEN_IN_BODY 时出现。
   * 用于跨站场景下 Cookie 被浏览器拒收时，改走 Authorization: Bearer。
   */
  token?: string
}

export interface PlayerStats {
  cluesCollected: number
  endingsUnlocked: number
  chaptersCompleted: number
}

export interface PlayerProfile {
  guestId: string
  currentChapterId: string | null
  currentNodeId: string | null
  variables: Record<string, string | number | boolean>
  collectedClueIds: string[]
  stats: PlayerStats
  updatedAt: string
}

export interface ChapterSummary {
  id: string
  number: string
  title: string
  /** 对应的小说章节 id（只读引用） */
  sourceChapterId: string
  cover: string
  coverAlt: string
  status: ContentStatus
  version: number
  playable: boolean
  note: string
  summary: string
  /** 章节封面资产（通过 assetId 解析，不写死路径） */
  coverAssetId?: string
  /** 服务端/本地引擎已求值：章节解锁条件是否满足 */
  unlocked?: boolean
}

export interface SceneSummary {
  id: string
  name: string
  image: string
  imageAlt: string
  description: string
  status: ContentStatus
  investigable: boolean
  note: string
}

export interface ClueSummary {
  id: string
  title: string
  summary: string
  /** 出处（已发布章节） */
  source: string
  sceneId: string | null
  relatedCharacterIds: string[]
  status: ContentStatus
  /** 线索图（assetId） */
  imageAssetId?: string
}

export interface EndingSummary {
  id: string
  title: string
  kind: string
  description: string
  status: ContentStatus
  /** 结局插画资产（assetId） */
  illustrationAssetId?: string
}

/** 关系值只读：仅服务端剧情事件可写（开发方案 §7.4） */
export interface RelationshipState {
  characterId: string
  kind: string
  value: number
}

export interface PendingPlaceholder {
  id: string
  title: string
  status: ContentStatus
}

export interface SaveSlot {
  slot: number
  name: string
  chapterId: string | null
  chapterVersion: number | null
  nodeId: string | null
  variables: Record<string, string | number | boolean>
  collectedClueIds: string[]
  createdAt: string
  updatedAt: string
}

export type Scalar = string | number | boolean
export type Variables = Record<string, Scalar>

/* ---------------- 剧情推进（服务端状态机） ---------------- */

export type AdvanceActionType = 'choice' | 'continue' | 'interact'

export interface AdvanceAction {
  type: AdvanceActionType
  targetId?: string
}

/** 客户端只提交「当前节点 + 动作」；任何状态字段都会被服务端拒绝 */
export interface AdvanceInput {
  chapterId: string
  chapterVersion: number
  nodeId: string
  action: AdvanceAction
}

export interface NodeChoice {
  id: string
  kind: 'choice' | 'next' | 'interact'
  label: string
  /** 服务端已求值：条件是否满足 */
  available: boolean
  /** 目标节点 id（用于相邻场景预加载与调试） */
  target?: string
}

export interface NodeView {
  id: string
  type: string
  speaker: string | null
  sceneId: string | null
  text: string
  choices: NodeChoice[]
  /** 说话者显示名（姓名牌用） */
  speakerName?: string | null
  /** 是否为章节入口节点 */
  entry?: boolean
  /** 正史节点 / 游戏原创分支 */
  origin?: 'canon' | 'original'
  /** 节点视觉表现：只含 assetId，由资产注册表解析成图片 */
  visual?: NodeVisual
  /** 结局节点自身解锁的结局 id；续玩直接落在结局节点时，据此还原结局卡片 */
  endingId?: string
}

export type EngineEvent =
  | { type: 'variable_changed'; key: string; value: Scalar }
  | { type: 'clue_granted'; clueId: string }
  | { type: 'relationship_changed'; characterId: string; kind: string; delta: number; value: number }
  | { type: 'ending_unlocked'; endingId: string }
  | { type: 'chapter_completed'; chapterId: string }
  | { type: 'skill_unlocked'; skillId: string }
  | { type: 'resource_granted'; code: string; amount: number }

export interface AdvanceState {
  chapterId: string
  chapterVersion: number
  nodeId: string
  variables: Variables
  stats: PlayerStats
}

export interface AdvanceResult {
  eventId: string
  idempotent: boolean
  node: NodeView
  state: AdvanceState
  events: EngineEvent[]
  chapterCompleted: boolean
  ending: EndingSummary | null
}

export interface ChapterNodes {
  chapterId: string
  version: number
  nodes: NodeView[]
}

/* ---------------- 本地数据迁移（qf-game:* → 云端） ---------------- */

export interface LocalMigrationProfile {
  collectedClueIds: string[]
  variables: Variables
  currentChapterId: string | null
  currentNodeId: string | null
}

export interface LocalMigrationSave {
  slot: number
  name: string
  chapterId: string | null
  nodeId: string | null
  variables: Variables
  collectedClueIds: string[]
}

export interface LocalMigrationSkill {
  skillId: string
  level: number
}

export interface LocalMigrationResource {
  code: string
  amount: number
}

/** 只包含 qf-game: 的白名单字段，不含任何 qf-rk:* 数据 */
export interface LocalMigrationPayload {
  sourceGuestId: string
  profile: LocalMigrationProfile
  saves: LocalMigrationSave[]
  /** 本地已获得的技能与等级（云端只升不降） */
  skills: LocalMigrationSkill[]
  /** 本地升级资源余额（云端取较大值） */
  resources: LocalMigrationResource[]
}

export interface MigrationRejectedItem {
  path: string
  reason: string
}

export type MigrationConflict =
  | { type: 'SAVE_SLOT'; slot: number; cloud: { name: string; updatedAt: string } }
  | { type: 'PROGRESS'; cloud: { chapterId: string | null; nodeId: string | null } }

export interface MigrationPreview {
  fingerprint: string
  idempotencyKey: string
  accepted: {
    clues: string[]
    saves: number[]
    variables: string[]
    skills: string[]
    resources: string[]
    position: { chapterId: string | null; nodeId: string | null } | null
  }
  rejected: MigrationRejectedItem[]
  conflicts: MigrationConflict[]
  canCommit: true
}

export type MigrationConflictPolicy = 'skip' | 'overwrite'
export type MigrationSelectionAction = 'skip' | 'write_empty_slot' | 'overwrite'

export interface MigrationSelection {
  slot: number
  action: MigrationSelectionAction
}

export interface MigrationCommitInput {
  idempotencyKey: string
  conflictPolicy: MigrationConflictPolicy
  selections: MigrationSelection[]
  payload: LocalMigrationPayload
}

export interface MigrationSummary {
  cluesGranted: number
  savesWritten: number
  conflictsSkipped: number
  overwrittenSlots: number[]
  variablesWritten: number
  skillsGranted: number
  resourcesWritten: number
  positionWritten: boolean
  rejected: MigrationRejectedItem[]
}

export interface MigrationCommitResult {
  migrationId: string
  status: 'committed'
  replayed: boolean
  result: MigrationSummary
}

export interface MigrationStatus {
  id: string
  status: string
  result: unknown
  error: { code: string | null; message: string | null } | null
  createdAt: string
  committedAt: string | null
}

/* ---------------- 技能系统 ---------------- */

/** 技能等级数值：伤害 / 治疗 / 冷却 / 升到该等级的资源消耗 */
export interface SkillLevelView {
  level: number
  damage: number
  heal: number
  cooldown: number
  cost: number
}

/** 技能内容（公开目录） */
export interface SkillSummary {
  id: string
  name: string
  description: string
  /** 归属角色 */
  characterId: string | null
  kind: string
  /** 升级消耗的资源 code */
  resourceCode: string
  /** 解锁提示 */
  unlockHint: string
  maxLevel: number
  levels: SkillLevelView[]
}

/** 玩家已获得的技能：数值已与角色数值体系联动 */
export interface PlayerSkill {
  skillId: string
  name: string
  description: string
  characterId: string | null
  kind: string
  level: number
  maxLevel: number
  damage: number
  heal: number
  cooldown: number
  /** 升到下一级需要的资源；已满级为 null */
  nextCost: number | null
  /** 当前资源是否足够升级 */
  canUpgrade: boolean
  unlockedAt: string
}

/** 升级资源余额 */
export interface SkillResource {
  code: string
  amount: number
}

export interface SkillUpgradeResult {
  idempotent: boolean
  skill: PlayerSkill
  resources: SkillResource[]
}

export interface CollectResult {
  clueId: string
  collected: boolean
  /** 重复提交同一线索时为 true，不重复发放 */
  idempotent: boolean
}

export interface BindResult {
  mode: 'placeholder'
  message: string
}

export type CharacterEntry = Character

export type GameApiMode = 'local' | 'http'
export type VerificationPurpose = 'register' | 'bind'

export interface LoadedSave extends SaveSlot {
  /** 存档绑定的章节版本与当前发布版本不同（节点仍存在） */
  contentUpdated?: boolean
  /** 存档中已下架而被跳过的线索数 */
  cluesSkipped?: number
}

/**
 * 玩家侧服务契约。Phase 1 由本地 Mock（localStorage）实现；
 * 后端落地后只替换实现，玩法代码不改。user_id 一律由服务端从会话注入，禁止前端传入。
 * 账号、推进与迁移相关方法仅 HTTP 模式可用，本地模式调用会抛出「不支持」。
 */
export interface GameApi {
  /** local = 本地 Mock（线上默认，不依赖后端）；http = 真实后端 */
  readonly mode: GameApiMode
  getSession(): Promise<GuestSession>
  /** 本地模式的占位绑定流程；HTTP 模式请使用 bind(email, password, code) */
  bindAccount(email: string): Promise<BindResult>
  sendVerificationCode(email: string, purpose: VerificationPurpose): Promise<void>
  register(email: string, password: string, code: string): Promise<GuestSession>
  login(email: string, password: string): Promise<GuestSession>
  logout(): Promise<void>
  /** 游客原地升级为账号：同一主体，云端游客数据保留 */
  bind(email: string, password: string, code: string): Promise<GuestSession>
  getProfile(): Promise<PlayerProfile>
  listChapters(): Promise<ChapterSummary[]>
  listScenes(): Promise<SceneSummary[]>
  listCharacters(): Promise<CharacterEntry[]>
  listClues(): Promise<ClueSummary[]>
  listEndings(): Promise<EndingSummary[]>
  listPendingPlaceholders(): Promise<PendingPlaceholder[]>
  /** 服务端已发放的线索 id（只读） */
  listMyClues(): Promise<string[]>
  /** 玩家已解锁的结局 id（只读）；用于区分「已解锁」与「尚未解锁」的结局 */
  listMyEndings(): Promise<string[]>
  /** 技能目录（已发布技能与等级曲线） */
  listSkills(): Promise<SkillSummary[]>
  /** 玩家已获得的技能（数值已与角色数值体系联动） */
  listMySkills(): Promise<PlayerSkill[]>
  /** 升级资源余额 */
  listSkillResources(): Promise<SkillResource[]>
  /** 升级技能：消耗资源，等级与数值由服务端判定 */
  upgradeSkill(skillId: string): Promise<SkillUpgradeResult>
  getRelationships(): Promise<RelationshipState[]>
  listSaves(): Promise<SaveSlot[]>
  /** overwrite 必须显式为 true 才会覆盖已有槽位（HTTP 模式由服务端强制） */
  createSave(slot: number, name?: string, overwrite?: boolean): Promise<SaveSlot>
  loadSave(slot: number): Promise<LoadedSave>
  deleteSave(slot: number): Promise<void>
  /** 仅本地模式可用；HTTP 模式下线索只由剧情事件发放 */
  collectClue(clueId: string): Promise<CollectResult>
  advance(input: AdvanceInput): Promise<AdvanceResult>
  listNodes(chapterId: string): Promise<ChapterNodes>
  /** 可用图片资产清单（只含 approved / published） */
  listAssets(): Promise<GameAsset[]>
  getContentVersion(): Promise<string>
  previewMigration(payload: LocalMigrationPayload): Promise<MigrationPreview>
  commitMigration(input: MigrationCommitInput): Promise<MigrationCommitResult>
  getMigration(migrationId: string): Promise<MigrationStatus>
  /** 注销并清除当前主体数据；账号需传密码 */
  resetAll(password?: string): Promise<void>
}

/** HTTP 模式的端点映射（与 server/src/modules 一一对应） */
export const ENDPOINTS = {
  getSession: { method: 'POST', path: '/api/game/session' },
  sendVerificationCode: { method: 'POST', path: '/api/game/auth/code' },
  register: { method: 'POST', path: '/api/game/auth/register' },
  login: { method: 'POST', path: '/api/game/auth/login' },
  logout: { method: 'POST', path: '/api/game/auth/logout' },
  bind: { method: 'POST', path: '/api/game/session/bind' },
  getProfile: { method: 'GET', path: '/api/game/me/profile' },
  listChapters: { method: 'GET', path: '/api/game/chapters' },
  listScenes: { method: 'GET', path: '/api/game/scenes' },
  listCharacters: { method: 'GET', path: '/api/game/characters' },
  listClues: { method: 'GET', path: '/api/game/clues' },
  listEndings: { method: 'GET', path: '/api/game/endings' },
  listPendingPlaceholders: { method: 'GET', path: '/api/game/pending-placeholders' },
  getContentVersion: { method: 'GET', path: '/api/game/content/version' },
  listMyClues: { method: 'GET', path: '/api/game/me/clues' },
  listSkills: { method: 'GET', path: '/api/game/skills' },
  listMySkills: { method: 'GET', path: '/api/game/me/skills' },
  listSkillResources: { method: 'GET', path: '/api/game/me/resources' },
  upgradeSkill: { method: 'POST', path: '/api/game/me/skills/{id}/upgrade' },
  getRelationships: { method: 'GET', path: '/api/game/me/relationships' },
  listSaves: { method: 'GET', path: '/api/game/me/saves' },
  createSave: { method: 'PUT', path: '/api/game/me/saves/{slot}' },
  loadSave: { method: 'POST', path: '/api/game/me/saves/{slot}/load' },
  deleteSave: { method: 'DELETE', path: '/api/game/me/saves/{slot}' },
  advance: { method: 'POST', path: '/api/game/me/advance' },
  listNodes: { method: 'GET', path: '/api/game/chapters/{id}/nodes' },
  listAssets: { method: 'GET', path: '/api/game/assets' },
  previewMigration: { method: 'POST', path: '/api/game/me/migration/preview' },
  commitMigration: { method: 'POST', path: '/api/game/me/migration/commit' },
  getMigration: { method: 'GET', path: '/api/game/me/migration/{id}' },
  resetAll: { method: 'DELETE', path: '/api/game/me' },
} as const
