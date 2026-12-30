import { characters, findCharacter } from '../../data/characters'
import {
  clues,
  endings,
  gameChapters,
  pendingPlaceholders,
  relationshipConfig,
  scenes,
  skillCatalog,
} from '../content/catalog'
import { findSkill } from '../content/skills'
import type { SkillConfig } from '../content/skills'
import { findStoryChapter, getStoryNode, storyChapters } from '../content/story'
import type { StoryChapterData, StoryNode } from '../content/story/types'
import { applyEffects, evaluateConditions } from '../engine/engine'
import type { EngineState } from '../engine/engine'
import { maxSkillLevel, nextUpgradeCost, skillNumbers, skillVariables } from '../engine/skills'
import { listAssets as listBundledAssets } from '../assets/registry'
import { isPlayableAsset } from '../assets/types'
import type {
  AdvanceInput,
  AdvanceResult,
  ChapterNodes,
  EndingSummary,
  GameApi,
  GuestSession,
  NodeView,
  PlayerProfile,
  PlayerSkill,
  SaveSlot,
  SkillResource,
  SkillSummary,
  SkillUpgradeResult,
} from './contract'
import type { KeyValueStore } from './storage'

/** 游戏数据根键：与既有站点的 qf-rk:* 完全隔离（风险 R10） */
export const GAME_ROOT_KEY = 'qf-game'
export const SAVE_SLOTS: readonly number[] = [1, 2, 3]

const GUEST_ID_KEY = `${GAME_ROOT_KEY}:guest-id`
const GUEST_CREATED_KEY = `${GAME_ROOT_KEY}:guest-created-at`

type Clock = () => string
type IdFactory = () => string

const defaultId: IdFactory = () => {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return `g-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`
}

const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === 'string')

const isVariables = (v: unknown): v is Record<string, string | number | boolean> =>
  !!v &&
  typeof v === 'object' &&
  !Array.isArray(v) &&
  Object.values(v as Record<string, unknown>).every(
    (x) => typeof x === 'string' || typeof x === 'number' || typeof x === 'boolean',
  )

const isSave = (v: unknown): v is SaveSlot => {
  if (!v || typeof v !== 'object') return false
  const s = v as Record<string, unknown>
  return (
    SAVE_SLOTS.includes(s.slot as number) &&
    typeof s.name === 'string' &&
    isStringArray(s.collectedClueIds) &&
    typeof s.createdAt === 'string' &&
    typeof s.updatedAt === 'string'
  )
}

const unsupported = (what: string): never => {
  throw new Error(`${what}需要真实后端（HTTP 模式）`)
}

const ACTION_KIND: Record<AdvanceInput['action']['type'], 'choice' | 'next' | 'interact'> = {
  choice: 'choice',
  continue: 'next',
  interact: 'interact',
}

/** 已发布技能：与目录的发布规则一致 */
const publishedSkills = () => skillCatalog.filter((s) => s.status === 'published')

const ENDINGS_KEY = 'endings'
const COMPLETED_KEY = 'completed-chapters'
const SKILLS_KEY = 'skills'
const RESOURCES_KEY = 'resources'

/** 本地记录：已获得技能（等级 + 解锁时间） */
interface LocalSkill {
  level: number
  unlockedAt: string
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object' && !Array.isArray(v)

/** 玩家技能视图：数值已与角色数值体系联动 */
const toPlayerSkill = (
  skill: SkillConfig,
  owned: LocalSkill,
  variables: Record<string, string | number | boolean>,
  resources: Record<string, number>,
): PlayerSkill => {
  const numbers = skillNumbers(skill, owned.level, variables)
  const cost = nextUpgradeCost(skill.levels, owned.level)
  return {
    skillId: skill.id,
    name: skill.name,
    description: skill.description,
    characterId: skill.characterId,
    kind: skill.kind,
    level: owned.level,
    maxLevel: maxSkillLevel(skill.levels),
    damage: numbers.damage,
    heal: numbers.heal,
    cooldown: numbers.cooldown,
    nextCost: cost,
    canUpgrade: cost !== null && (resources[skill.resourceCode] ?? 0) >= cost,
    unlockedAt: owned.unlockedAt,
  }
}

/** 已发布线索的 id 集合：用于校验剧情发放的线索确实存在（与服务端校验一致） */
const PUBLISHED_CLUE_IDS: ReadonlySet<string> = new Set(
  clues.filter((c) => c.status === 'published').map((c) => c.id),
)

/**
 * 本地 Mock 服务层：实现 GameApi 契约，数据存放在传入的键值存储中。
 * 模拟"游客会话 + 按 guestId 隔离"，仅用于验证玩法与信息架构；
 * 不提供服务端可信校验、真实用户隔离与跨设备能力（开发方案 §7.4）。
 */
export function createLocalGameApi(
  store: KeyValueStore,
  now: Clock = () => new Date().toISOString(),
  makeId: IdFactory = defaultId,
): GameApi {
  let session: GuestSession | null = null

  const ensureSession = (): GuestSession => {
    if (session) return session
    let guestId = store.getItem(GUEST_ID_KEY)
    let createdAt = store.getItem(GUEST_CREATED_KEY)
    if (!guestId || !createdAt) {
      guestId = makeId()
      createdAt = now()
      store.setItem(GUEST_ID_KEY, guestId)
      store.setItem(GUEST_CREATED_KEY, createdAt)
    }
    session = { guestId, createdAt, account: null }
    return session
  }

  /** 所有玩家数据都挂在当前游客会话下，调用方无法指定别人的 id */
  const key = (name: string) => `${GAME_ROOT_KEY}:${ensureSession().guestId}:${name}`

  /** 已获得的技能：等级与解锁时间 */
  const readSkills = (): Record<string, LocalSkill> => {
    const raw = store.getItem(key(SKILLS_KEY))
    if (!raw) return {}
    try {
      const parsed: unknown = JSON.parse(raw)
      if (!isRecord(parsed)) return {}
      const out: Record<string, LocalSkill> = {}
      for (const [code, entry] of Object.entries(parsed)) {
        if (!isRecord(entry)) continue
        const level = Number(entry.level)
        if (!Number.isFinite(level) || level < 1) continue
        const unlockedAt = typeof entry.unlockedAt === 'string' ? entry.unlockedAt : now()
        out[code] = { level: Math.trunc(level), unlockedAt }
      }
      return out
    } catch {
      return {}
    }
  }

  /** 升级资源余额 */
  const readResources = (): Record<string, number> => {
    const raw = store.getItem(key(RESOURCES_KEY))
    if (!raw) return {}
    try {
      const parsed: unknown = JSON.parse(raw)
      if (!isRecord(parsed)) return {}
      const out: Record<string, number> = {}
      for (const [code, amount] of Object.entries(parsed)) {
        const value = Number(amount)
        if (!Number.isFinite(value) || value < 0) continue
        out[code] = Math.trunc(value)
      }
      return out
    } catch {
      return {}
    }
  }

  const defaultProfile = (guestId: string): PlayerProfile => ({
    guestId,
    currentChapterId: null,
    currentNodeId: null,
    variables: {},
    collectedClueIds: [],
    stats: { cluesCollected: 0, endingsUnlocked: 0, chaptersCompleted: 0 },
    updatedAt: now(),
  })

  const readProfile = (): PlayerProfile => {
    const { guestId } = ensureSession()
    const raw = store.getItem(key('profile'))
    if (!raw) return defaultProfile(guestId)
    try {
      const v = JSON.parse(raw) as Partial<PlayerProfile>
      const collected = isStringArray(v.collectedClueIds) ? v.collectedClueIds : []
      return {
        guestId,
        currentChapterId: typeof v.currentChapterId === 'string' ? v.currentChapterId : null,
        currentNodeId: typeof v.currentNodeId === 'string' ? v.currentNodeId : null,
        variables: isVariables(v.variables) ? v.variables : {},
        collectedClueIds: collected,
        stats: {
          cluesCollected: collected.length,
          endingsUnlocked: Number(v.stats?.endingsUnlocked) || 0,
          chaptersCompleted: Number(v.stats?.chaptersCompleted) || 0,
        },
        updatedAt: typeof v.updatedAt === 'string' ? v.updatedAt : now(),
      }
    } catch {
      return defaultProfile(guestId)
    }
  }

  /** 写入失败（配额满/存储被禁用）必须让调用方知道：否则会"提示已保存但实际没存" */
  const write = (name: string, value: string): void => {
    if (!store.setItem(key(name), value)) {
      throw new Error('本地存储写入失败（可能已满或被浏览器禁用），进度没有保存')
    }
  }

  const writeProfile = (profile: PlayerProfile) => {
    write('profile', JSON.stringify(profile))
  }

  const readSaves = (): SaveSlot[] => {
    const raw = store.getItem(key('saves'))
    if (!raw) return []
    try {
      const v: unknown = JSON.parse(raw)
      if (!Array.isArray(v)) return []
      return v.filter(isSave).sort((a, b) => a.slot - b.slot)
    } catch {
      return []
    }
  }

  const writeSaves = (saves: SaveSlot[]) => {
    write('saves', JSON.stringify(saves))
  }

  const assertSlot = (slot: number) => {
    if (!SAVE_SLOTS.includes(slot)) throw new Error('存档槽位无效')
  }

  const readList = (name: string): string[] => {
    const raw = store.getItem(key(name))
    if (!raw) return []
    try {
      const v: unknown = JSON.parse(raw)
      return isStringArray(v) ? v : []
    } catch {
      return []
    }
  }

  const writeList = (name: string, list: string[]) => {
    write(name, JSON.stringify(list))
  }

  /** 本地引擎状态：与服务端 loadEngineState 语义一致（关系数值待作者确认，本地恒为空） */
  const loadState = (profile: PlayerProfile): EngineState => ({
    variables: { ...profile.variables },
    clues: new Set(profile.collectedClueIds),
    relationships: new Map(),
    completedChapters: new Set(readList(COMPLETED_KEY)),
    endings: new Set(readList(ENDINGS_KEY)),
    relationshipBounds: new Map(),
    skills: new Set(Object.keys(readSkills())),
    resources: new Map(Object.entries(readResources())),
  })

  const toNodeView = (chapter: StoryChapterData, node: StoryNode, state: EngineState): NodeView => {
    // 结局节点自带它解锁的结局：推进时由 ending 事件给出，续玩时从节点效果还原
    const endingId = node.effects?.find((e) => e.kind === 'unlock_ending')?.subject
    return {
      id: node.code,
      type: node.type,
      speaker: node.speaker ?? null,
      speakerName: node.speaker ? findCharacter(node.speaker)?.name ?? null : null,
      entry: !!node.entry,
      sceneId: node.sceneId ?? null,
      text: node.text,
      origin: node.origin,
      ...(node.visual ? { visual: node.visual } : {}),
      ...(endingId ? { endingId } : {}),
      choices: node.choices.map((c) => {
        const target = getStoryNode(chapter, c.target)
        return {
          id: c.code,
          kind: c.kind,
          label: c.label,
          target: c.target,
          available: evaluateConditions([...(c.conditions ?? []), ...(target?.conditions ?? [])], state),
        }
      }),
    }
  }

  return {
    mode: 'local',

    async getSession() {
      return ensureSession()
    },

    async sendVerificationCode() {
      return unsupported('邮箱验证码')
    },

    async register() {
      return unsupported('账号注册')
    },

    async login() {
      return unsupported('账号登录')
    },

    async logout() {
      return unsupported('退出登录')
    },

    async bind() {
      return unsupported('账号绑定')
    },

    async bindAccount(email) {
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) throw new Error('邮箱格式不正确')
      // 占位流程：不保存任何账号信息（最小化收集）
      return { mode: 'placeholder', message: '原型阶段：绑定流程为占位，未接入后端，也未保存任何账号信息。' }
    },

    async getProfile() {
      return readProfile()
    },

    async listChapters() {
      const state = loadState(readProfile())
      return gameChapters
        .filter((c) => c.status === 'published')
        .map((c) => {
          const story = findStoryChapter(c.id)
          return story ? { ...c, unlocked: evaluateConditions(story.unlock ?? [], state) } : c
        })
    },

    async listScenes() {
      return scenes.filter((s) => s.status === 'published')
    },

    async listCharacters() {
      return characters
    },

    async listClues() {
      return clues.filter((c) => c.status === 'published')
    },

    async listEndings() {
      return endings.filter((e) => e.status === 'published')
    },

    async listPendingPlaceholders() {
      return pendingPlaceholders.filter((p) => p.status === 'pending_author')
    },

    async getRelationships() {
      return relationshipConfig
    },

    async listSaves() {
      return readSaves()
    },

    async createSave(slot, name, overwrite) {
      assertSlot(slot)
      const profile = readProfile()
      const saves = readSaves()
      const existing = saves.find((s) => s.slot === slot)
      // 与 HTTP 模式保持一致：覆盖已有槽位必须显式 overwrite（契约要求）
      if (existing && overwrite !== true) {
        throw new Error(`槽位 ${slot} 已有存档，覆盖需要显式指定 overwrite`)
      }
      const at = now()
      const save: SaveSlot = {
        slot,
        name: name?.trim() || existing?.name || `存档 ${slot}`,
        chapterId: profile.currentChapterId,
        chapterVersion: null,
        nodeId: profile.currentNodeId,
        variables: profile.variables,
        collectedClueIds: profile.collectedClueIds,
        createdAt: existing?.createdAt ?? at,
        updatedAt: at,
      }
      writeSaves([...saves.filter((s) => s.slot !== slot), save])
      return save
    },

    async loadSave(slot) {
      assertSlot(slot)
      const save = readSaves().find((s) => s.slot === slot)
      if (!save) throw new Error(`槽位 ${slot} 没有存档`)
      const profile = readProfile()
      // 存档快照里的 skill_* 派生数值可能落后于当前技能等级：按当前等级重算
      const skills = readSkills()
      const variables = { ...save.variables }
      for (const skill of publishedSkills()) {
        const owned = skills[skill.id]
        if (!owned) continue
        Object.assign(variables, skillVariables(skill, owned.level, variables))
      }
      writeProfile({
        ...profile,
        currentChapterId: save.chapterId,
        currentNodeId: save.nodeId,
        variables,
        collectedClueIds: save.collectedClueIds,
        stats: { ...profile.stats, cluesCollected: save.collectedClueIds.length },
        updatedAt: now(),
      })
      return save
    },

    async deleteSave(slot) {
      assertSlot(slot)
      writeSaves(readSaves().filter((s) => s.slot !== slot))
    },

    async collectClue(clueId) {
      const clue = clues.find((c) => c.id === clueId && c.status === 'published')
      if (!clue) throw new Error('线索不存在或尚未发布')
      const profile = readProfile()
      // 幂等键：guestId + clueId（会话 + 线索），重复提交不重复发放
      if (profile.collectedClueIds.includes(clueId)) {
        return { clueId, collected: true, idempotent: true }
      }
      const collectedClueIds = [...profile.collectedClueIds, clueId]
      writeProfile({
        ...profile,
        collectedClueIds,
        stats: { ...profile.stats, cluesCollected: collectedClueIds.length },
        updatedAt: now(),
      })
      return { clueId, collected: true, idempotent: false }
    },

    async listMyClues() {
      return readProfile().collectedClueIds
    },

    async listMyEndings() {
      return readList(ENDINGS_KEY)
    },

    async listSkills(): Promise<SkillSummary[]> {
      return publishedSkills().map((skill) => ({
        id: skill.id,
        name: skill.name,
        description: skill.description,
        characterId: skill.characterId,
        kind: skill.kind,
        resourceCode: skill.resourceCode,
        unlockHint: skill.unlockHint,
        maxLevel: maxSkillLevel(skill.levels),
        levels: skill.levels.map((l) => ({
          level: l.level,
          damage: l.damage,
          heal: l.heal,
          cooldown: l.cooldown,
          cost: l.cost,
        })),
      }))
    },

    async listMySkills(): Promise<PlayerSkill[]> {
      const skills = readSkills()
      const variables = readProfile().variables
      const resources = readResources()
      return publishedSkills()
        .filter((skill) => skills[skill.id] !== undefined)
        .map((skill) => toPlayerSkill(skill, skills[skill.id], variables, resources))
    },

    async listSkillResources(): Promise<SkillResource[]> {
      return Object.entries(readResources()).map(([code, amount]) => ({ code, amount }))
    },

    async upgradeSkill(skillId: string): Promise<SkillUpgradeResult> {
      const skill = findSkill(skillId)
      if (!skill) throw new Error('技能不存在或尚未发布')
      const skills = readSkills()
      const owned = skills[skillId]
      if (!owned) throw new Error('尚未获得该技能，无法升级')
      const cost = nextUpgradeCost(skill.levels, owned.level)
      if (cost === null) throw new Error('该技能已满级')

      const resources = readResources()
      const balance = resources[skill.resourceCode] ?? 0
      if (balance < cost) throw new Error('资源不足，无法升级该技能')
      resources[skill.resourceCode] = balance - cost

      const nextLevel = owned.level + 1
      skills[skillId] = { ...owned, level: nextLevel }
      write(RESOURCES_KEY, JSON.stringify(resources))
      write(SKILLS_KEY, JSON.stringify(skills))

      // 派生数值写回玩家变量：剧情条件即可读取升级后的技能数值
      const profile = readProfile()
      const variables = { ...profile.variables }
      Object.assign(variables, skillVariables(skill, nextLevel, variables))
      writeProfile({ ...profile, variables, updatedAt: now() })

      return {
        idempotent: false,
        skill: toPlayerSkill(skill, skills[skillId], variables, resources),
        resources: Object.entries(resources).map(([code, amount]) => ({ code, amount })),
      }
    },

    async advance(input: AdvanceInput): Promise<AdvanceResult> {
      const chapter = findStoryChapter(input.chapterId)
      if (!chapter) throw new Error('章节不存在或暂无可玩内容')
      if (chapter.version !== input.chapterVersion) throw new Error('章节内容已更新，请刷新后继续')

      const node = getStoryNode(chapter, input.nodeId)
      if (!node) throw new Error('节点不属于该章节版本')

      const profile = readProfile()
      const state = loadState(profile)
      const isCurrent = profile.currentChapterId === chapter.code && profile.currentNodeId === node.code
      if (!isCurrent) {
        if (!node.entry) throw new Error('无法从当前位置到达该节点')
        const inProgress =
          profile.currentChapterId === chapter.code &&
          !!profile.currentNodeId &&
          !state.completedChapters.has(chapter.code)
        if (inProgress) throw new Error('章节进行中，不能从入口重新开始')
      }

      const kind = ACTION_KIND[input.action.type]
      const choice = node.choices.find(
        (c) => c.kind === kind && (!input.action.targetId || c.code === input.action.targetId),
      )
      if (!choice) throw new Error('动作不属于该节点')

      const target = getStoryNode(chapter, choice.target)
      if (!target) throw new Error('内容配置错误：选项指向了不存在的节点')

      if (!evaluateConditions([...(choice.conditions ?? []), ...(target.conditions ?? [])], state)) {
        throw new Error('当前条件不满足，无法执行该动作')
      }

      // 先应用出口效果，再应用目标节点效果（与服务端顺序一致）
      const events = applyEffects([...(choice.effects ?? []), ...(target.effects ?? [])], state, {
        chapterCode: chapter.code,
        // 传入已发布线索清单：发放不存在的线索要当场报内容错误，而不是静默计入统计
        knownClueIds: PUBLISHED_CLUE_IDS,
      })
      // 条件解锁：技能解锁条件与剧情条件同一套求值
      const skills = readSkills()
      for (const skill of publishedSkills()) {
        if (state.skills.has(skill.id)) continue
        if (skill.unlock.length === 0) continue
        if (!evaluateConditions(skill.unlock, state)) continue
        state.skills.add(skill.id)
        events.push({ type: 'skill_unlocked', skillId: skill.id })
      }
      // 剧情效果解锁的技能同样登记（解锁时间为本次推进时间）
      for (const code of state.skills) {
        if (!skills[code]) skills[code] = { level: 1, unlockedAt: now() }
      }
      // 派生数值写回玩家变量：剧情条件即可读取技能数值
      for (const skill of publishedSkills()) {
        if (!state.skills.has(skill.id)) continue
        Object.assign(state.variables, skillVariables(skill, skills[skill.id]?.level ?? 1, state.variables))
      }
      const chapterCompleted = events.some((e) => e.type === 'chapter_completed')
      const endingEvent = events.find((e) => e.type === 'ending_unlocked')
      const ending: EndingSummary | null = endingEvent
        ? endings.find((e) => e.id === endingEvent.endingId && e.status === 'published') ?? null
        : null

      const nextProfile: PlayerProfile = {
        ...profile,
        currentChapterId: chapter.code,
        currentNodeId: target.code,
        variables: { ...state.variables },
        collectedClueIds: [...state.clues],
        stats: {
          cluesCollected: state.clues.size,
          endingsUnlocked: state.endings.size,
          chaptersCompleted: state.completedChapters.size,
        },
        updatedAt: now(),
      }
      writeProfile(nextProfile)
      writeList(ENDINGS_KEY, [...state.endings])
      writeList(COMPLETED_KEY, [...state.completedChapters])
      write(SKILLS_KEY, JSON.stringify(skills))
      write(RESOURCES_KEY, JSON.stringify(Object.fromEntries(state.resources)))

      return {
        eventId: makeId(),
        idempotent: false,
        node: toNodeView(chapter, target, state),
        state: {
          chapterId: chapter.code,
          chapterVersion: chapter.version,
          nodeId: target.code,
          variables: { ...state.variables },
          stats: nextProfile.stats,
        },
        events,
        chapterCompleted,
        ending,
      }
    },

    async listNodes(chapterId: string): Promise<ChapterNodes> {
      const chapter = findStoryChapter(chapterId)
      if (!chapter) throw new Error('章节不存在或暂无可玩内容')
      const state = loadState(readProfile())
      return {
        chapterId: chapter.code,
        version: chapter.version,
        nodes: chapter.nodes.map((n) => toNodeView(chapter, n, state)),
      }
    },

    async listAssets() {
      return listBundledAssets().filter(isPlayableAsset)
    },

    async getContentVersion() {
      return `local-${storyChapters.map((c) => `${c.code}@${c.version}:${c.nodes.length}`).join(',')}`
    },

    async previewMigration() {
      return unsupported('本地数据迁移')
    },

    async commitMigration() {
      return unsupported('本地数据迁移')
    },

    async getMigration() {
      return unsupported('本地数据迁移')
    },

    async resetAll() {
      for (const k of store.keys()) {
        if (k.startsWith(`${GAME_ROOT_KEY}:`)) store.removeItem(k)
      }
      session = null
    },
  }
}
