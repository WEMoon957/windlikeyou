import { characters } from '../../data/characters'
import { clues, endings, gameChapters, pendingPlaceholders, relationshipConfig, scenes } from '../content/catalog'
import type { GameApi, GuestSession, PlayerProfile, SaveSlot } from './contract'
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

  const writeProfile = (profile: PlayerProfile) => {
    store.setItem(key('profile'), JSON.stringify(profile))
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
    store.setItem(key('saves'), JSON.stringify(saves))
  }

  const assertSlot = (slot: number) => {
    if (!SAVE_SLOTS.includes(slot)) throw new Error('存档槽位无效')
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
      return gameChapters.filter((c) => c.status === 'published')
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

    async createSave(slot, name) {
      assertSlot(slot)
      const profile = readProfile()
      const saves = readSaves()
      const existing = saves.find((s) => s.slot === slot)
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
      writeProfile({
        ...profile,
        currentChapterId: save.chapterId,
        currentNodeId: save.nodeId,
        variables: save.variables,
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

    async advance() {
      return unsupported('剧情推进')
    },

    async listNodes() {
      return unsupported('章节节点读取')
    },

    async getContentVersion() {
      return unsupported('内容版本读取')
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
