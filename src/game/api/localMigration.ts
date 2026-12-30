import type {
  LocalMigrationPayload,
  LocalMigrationResource,
  LocalMigrationSave,
  LocalMigrationSkill,
  Variables,
} from './contract'
import { GAME_ROOT_KEY } from './localGameApi'
import type { KeyValueStore } from './storage'

const isScalar = (v: unknown): v is string | number | boolean =>
  typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'

/** 只保留服务端白名单允许的变量（键名规则 + 标量值），其余丢弃以免整份数据被拒 */
const toVariables = (v: unknown): Variables => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {}
  const out: Variables = {}
  for (const [key, value] of Object.entries(v as Record<string, unknown>)) {
    if (/^[a-z][a-z0-9_]{0,63}$/.test(key) && isScalar(value)) out[key] = value
  }
  return out
}

const toIdList = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 64).slice(0, 500) : []

const toId = (v: unknown): string | null => (typeof v === 'string' && v.length <= 64 ? v : null)

const CODE_RE = /^[a-z][a-z0-9_]{0,63}$/

/** 技能：只保留编码合法、等级在 1–20 之间的条目 */
const toSkills = (v: unknown): LocalMigrationSkill[] =>
  Array.isArray(v)
    ? v
        .map((item) => {
          const s = (item ?? {}) as Record<string, unknown>
          const level = Number(s.level)
          return {
            skillId: typeof s.skillId === 'string' ? s.skillId : '',
            level: Number.isInteger(level) ? level : 0,
          }
        })
        .filter((s) => CODE_RE.test(s.skillId) && s.level >= 1 && s.level <= 20)
        .slice(0, 50)
    : []

/** 资源：只保留编码合法、余额非负的条目 */
const toResources = (v: unknown): LocalMigrationResource[] =>
  Array.isArray(v)
    ? v
        .map((item) => {
          const r = (item ?? {}) as Record<string, unknown>
          const amount = Number(r.amount)
          return {
            code: typeof r.code === 'string' ? r.code : '',
            amount: Number.isInteger(amount) ? amount : -1,
          }
        })
        .filter((r) => CODE_RE.test(r.code) && r.amount >= 0 && r.amount <= 100000)
        .slice(0, 20)
    : []

const readJson = (raw: string | null): unknown => {
  if (!raw) return null
  try {
    return JSON.parse(raw)
  } catch {
    return null
  }
}

/**
 * 读取本机 qf-game:* 数据并生成迁移上传体；没有可迁移内容时返回 null。
 * 只读取游戏数据键，不触碰 qf-rk:*（如意坊信件与阅读进度）。
 */
export function collectLocalMigrationPayload(store: KeyValueStore): LocalMigrationPayload | null {
  const sourceGuestId = store.getItem(`${GAME_ROOT_KEY}:guest-id`)
  if (!sourceGuestId || sourceGuestId.length > 80) return null

  const profile = (readJson(store.getItem(`${GAME_ROOT_KEY}:${sourceGuestId}:profile`)) ?? {}) as Record<
    string,
    unknown
  >
  const rawSaves = readJson(store.getItem(`${GAME_ROOT_KEY}:${sourceGuestId}:saves`))
  const skills = toSkills(readJson(store.getItem(`${GAME_ROOT_KEY}:${sourceGuestId}:skills`)))
  const resources = toResources(readJson(store.getItem(`${GAME_ROOT_KEY}:${sourceGuestId}:resources`)))

  const saves: LocalMigrationSave[] = Array.isArray(rawSaves)
    ? rawSaves
        .map((item) => {
          const s = (item ?? {}) as Record<string, unknown>
          const slot = Number(s.slot)
          return {
            slot,
            name: typeof s.name === 'string' ? s.name.slice(0, 40) : `存档 ${slot}`,
            chapterId: toId(s.chapterId),
            nodeId: toId(s.nodeId),
            variables: toVariables(s.variables),
            collectedClueIds: toIdList(s.collectedClueIds),
          }
        })
        .filter((s) => Number.isInteger(s.slot) && s.slot >= 1 && s.slot <= 3)
        .slice(0, 3)
    : []

  const payload: LocalMigrationPayload = {
    sourceGuestId,
    profile: {
      collectedClueIds: toIdList(profile.collectedClueIds),
      variables: toVariables(profile.variables),
      currentChapterId: toId(profile.currentChapterId),
      currentNodeId: toId(profile.currentNodeId),
    },
    saves,
    skills,
    resources,
  }

  const empty =
    payload.profile.collectedClueIds.length === 0 &&
    Object.keys(payload.profile.variables).length === 0 &&
    !payload.profile.currentChapterId &&
    !payload.profile.currentNodeId &&
    payload.saves.length === 0 &&
    skills.length === 0 &&
    resources.length === 0
  return empty ? null : payload
}
