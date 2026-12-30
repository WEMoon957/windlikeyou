import type { Database, Queryable, TxHandle } from '../../database/client'
import { forUser } from '../../database/repositories/userScope'
import { STORY_SLUG } from '../../database/seedContent'
import { AppError } from '../../errors'
import { withIdempotency } from '../../middleware/idempotency'
import { evaluateConditions } from '../advance/engine'
import type { EngineState, Scalar } from '../advance/engine'
import {
  listPlayerResourceRows,
  listPlayerSkillRows,
  listPlayerVariables,
  listSkillConditions,
  listSkillLevels,
  listSkillRows,
  SKILL_SELECT,
} from './repository'
import type { SkillLevelRow, SkillRow } from './repository'
import { maxSkillLevel, nextUpgradeCost, skillNumbers, skillVariables } from './values'

/** 技能等级数值（与前端契约一一对应） */
export interface SkillLevelView {
  level: number
  damage: number
  heal: number
  cooldown: number
  cost: number
}

/** 技能内容（公开） */
export interface SkillSummary {
  id: string
  name: string
  description: string
  characterId: string | null
  kind: string
  resourceCode: string
  unlockHint: string
  maxLevel: number
  levels: SkillLevelView[]
}

/** 玩家已获得的技能（含与角色数值联动后的有效数值） */
export interface PlayerSkillView {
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

/** 玩家资源余额 */
export interface SkillResourceView {
  code: string
  amount: number
}

export interface SkillUpgradeResult {
  idempotent: boolean
  skill: PlayerSkillView
  resources: SkillResourceView[]
}

const valueConfig = (skill: SkillRow, levels: SkillLevelRow[]) => ({
  levels,
  powerVariable: skill.power_variable,
  damagePowerWeight: skill.damage_power_weight,
  healPowerWeight: skill.heal_power_weight,
})

const toLevels = (levels: SkillLevelRow[]): SkillLevelView[] =>
  levels.map((l) => ({
    level: l.level,
    damage: l.damage,
    heal: l.heal,
    cooldown: l.cooldown,
    cost: l.cost,
  }))

const toPlayerSkillView = (
  skill: SkillRow,
  levels: SkillLevelRow[],
  level: number,
  variables: Record<string, Scalar>,
  balance: Map<string, number>,
): PlayerSkillView => {
  const numbers = skillNumbers(valueConfig(skill, levels), level, variables)
  const cost = nextUpgradeCost(levels, level)
  return {
    skillId: skill.code,
    name: skill.title,
    description: skill.description,
    characterId: skill.character_code,
    kind: skill.kind,
    level,
    maxLevel: maxSkillLevel(levels),
    damage: numbers.damage,
    heal: numbers.heal,
    cooldown: numbers.cooldown,
    nextCost: cost,
    canUpgrade: cost !== null && (balance.get(skill.resource_code) ?? 0) >= cost,
    unlockedAt: '',
  }
}

/** 已发布技能目录（公开内容） */
export async function listSkills(db: Queryable): Promise<SkillSummary[]> {
  const rows = await listSkillRows(db)
  const levels = await listSkillLevels(db, rows.map((r) => r.id))
  return rows.map((r) => ({
    id: r.code,
    name: r.title,
    description: r.description,
    characterId: r.character_code,
    kind: r.kind,
    resourceCode: r.resource_code,
    unlockHint: r.unlock_hint,
    maxLevel: maxSkillLevel(levels.get(r.id) ?? []),
    levels: toLevels(levels.get(r.id) ?? []),
  }))
}

/** 玩家已获得的技能 */
export async function listMySkills(db: Queryable, userId: string): Promise<PlayerSkillView[]> {
  const rows = await listSkillRows(db)
  const levels = await listSkillLevels(db, rows.map((r) => r.id))
  const owned = await listPlayerSkillRows(db, userId)
  const variables = (await listPlayerVariables(db, userId)) as Record<string, Scalar>
  const resources = await listPlayerResourceRows(db, userId)
  const balance = new Map(resources.map((r) => [r.code, r.amount]))

  const byCode = new Map(rows.map((r) => [r.code, r]))
  const views: PlayerSkillView[] = []
  for (const row of owned) {
    const skill = byCode.get(row.code)
    if (!skill) continue
    const view = toPlayerSkillView(skill, levels.get(skill.id) ?? [], row.level, variables, balance)
    views.push({ ...view, unlockedAt: new Date(row.unlocked_at).toISOString() })
  }
  return views
}

/** 玩家资源余额 */
export async function listMyResources(db: Queryable, userId: string): Promise<SkillResourceView[]> {
  const rows = await listPlayerResourceRows(db, userId)
  return rows.map((r) => ({ code: r.code, amount: r.amount }))
}

/**
 * 条件解锁：技能解锁条件与剧情条件同一套求值，
 * 推进剧情后自动解锁满足条件的技能（完成特定任务、剧情标记达标等）。
 * 没有解锁条件的技能只能由剧情效果显式解锁。
 */
export async function unlockEligibleSkills(
  tx: TxHandle,
  userId: string,
  state: EngineState,
): Promise<string[]> {
  const scope = forUser(tx, userId)
  const { rows } = await tx.query<SkillRow>(SKILL_SELECT, [STORY_SLUG])
  if (rows.length === 0) return []
  const conditions = await listSkillConditions(tx, rows.map((r) => r.id))

  const unlocked: string[] = []
  for (const skill of rows) {
    if (state.skills.has(skill.code)) continue
    const list = conditions.get(skill.id) ?? []
    if (list.length === 0) continue
    if (!evaluateConditions(list, state)) continue
    const inserted = await scope.query<{ id: string }>(
      `INSERT INTO player_skills (user_id, skill_id) VALUES ($1, $2)
       ON CONFLICT (user_id, skill_id) DO NOTHING RETURNING id`,
      [skill.id],
    )
    if (inserted.rows.length === 0) continue
    state.skills.add(skill.code)
    unlocked.push(skill.code)
  }
  return unlocked
}

/**
 * 派生数值写回玩家变量：skill_<code>_damage / _heal / _cooldown / _level。
 * 剧情条件即可读取这些变量，技能升级的效果因此能反过来影响剧情分支。
 */
export async function syncSkillVariables(
  tx: TxHandle,
  userId: string,
  state: EngineState,
): Promise<void> {
  const scope = forUser(tx, userId)
  const owned = await scope.query<{ code: string; level: number }>(
    `SELECT s.code, ps.level FROM player_skills ps
     JOIN story_skills s ON s.id = ps.skill_id
     WHERE ps.user_id = $1`,
  )
  if (owned.rows.length === 0) return
  const rows = await listSkillRows(tx)
  const levels = await listSkillLevels(tx, rows.map((r) => r.id))
  const byCode = new Map(rows.map((r) => [r.code, r]))
  for (const row of owned.rows) {
    const skill = byCode.get(row.code)
    if (!skill) continue
    const derived = skillVariables(
      skill.code,
      valueConfig(skill, levels.get(skill.id) ?? []),
      row.level,
      state.variables,
    )
    Object.assign(state.variables, derived)
  }
}

/** 把某个技能的派生数值写回玩家变量 */
async function writeDerivedVariables(
  scope: ReturnType<typeof forUser>,
  skill: SkillRow,
  levels: SkillLevelRow[],
  level: number,
  variables: Record<string, Scalar>,
): Promise<void> {
  const derived = skillVariables(skill.code, valueConfig(skill, levels), level, variables)
  for (const [key, value] of Object.entries(derived)) {
    await scope.query(
      `INSERT INTO player_variables (user_id, key, value, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, JSON.stringify(value)],
    )
  }
}

/**
 * 整体覆盖玩家变量之后（读档）重新写回技能派生数值：
 * 存档快照里的 skill_* 可能落后于当前技能等级，直接沿用会与技能面板对不上。
 */
export async function persistSkillVariables(tx: TxHandle, userId: string): Promise<void> {
  const scope = forUser(tx, userId)
  const owned = await scope.query<{ code: string; level: number }>(
    `SELECT s.code, ps.level FROM player_skills ps
     JOIN story_skills s ON s.id = ps.skill_id
     WHERE ps.user_id = $1`,
  )
  if (owned.rows.length === 0) return
  const rows = await listSkillRows(tx)
  const levels = await listSkillLevels(tx, rows.map((r) => r.id))
  const variables = (await listPlayerVariables(tx, userId)) as Record<string, Scalar>
  const byCode = new Map(rows.map((r) => [r.code, r]))
  for (const row of owned.rows) {
    const skill = byCode.get(row.code)
    if (!skill) continue
    await writeDerivedVariables(scope, skill, levels.get(skill.id) ?? [], row.level, variables)
  }
}

async function runUpgrade(tx: TxHandle, userId: string, skillCode: string): Promise<SkillUpgradeResult> {
  const scope = forUser(tx, userId)

  const { rows: skillRows } = await tx.query<SkillRow>(SKILL_SELECT, [STORY_SLUG])
  const skill = skillRows.find((r) => r.code === skillCode)
  if (!skill) throw new AppError('SKILL_NOT_FOUND', '技能不存在或尚未发布')

  // 锁住玩家技能行：并发升级不会重复扣费，也不会越过等级上限
  const { rows: ownedRows } = await scope.query<{ id: string; level: number }>(
    `SELECT ps.id, ps.level FROM player_skills ps
     JOIN story_skills s ON s.id = ps.skill_id
     WHERE ps.user_id = $1 AND s.code = $2
     FOR UPDATE OF ps`,
    [skillCode],
  )
  const owned = ownedRows[0]
  if (!owned) throw new AppError('SKILL_NOT_OWNED', '尚未获得该技能，无法升级')

  const levels = (await listSkillLevels(tx, [skill.id])).get(skill.id) ?? []
  const cost = nextUpgradeCost(levels, owned.level)
  if (cost === null) throw new AppError('SKILL_MAX_LEVEL', '该技能已满级')

  // 扣资源：条件更新保证余额不会被扣成负数
  const spent = await scope.query<{ amount: number }>(
    `UPDATE player_resources SET amount = amount - $3, updated_at = now()
     WHERE user_id = $1 AND code = $2 AND amount >= $3
     RETURNING amount`,
    [skill.resource_code, cost],
  )
  if (spent.rows.length === 0) {
    throw new AppError('INSUFFICIENT_RESOURCE', '资源不足，无法升级该技能', { required: cost })
  }

  const nextLevel = owned.level + 1
  await scope.query(
    'UPDATE player_skills SET level = $3, upgraded_at = now() WHERE user_id = $1 AND id = $2',
    [owned.id, nextLevel],
  )

  // 派生数值写回玩家变量：剧情条件即可读取升级后的技能数值
  const variables = (await listPlayerVariables(tx, userId)) as Record<string, Scalar>
  await writeDerivedVariables(scope, skill, levels, nextLevel, variables)

  const resourceRows = await listPlayerResourceRows(tx, userId)
  const balance = new Map(resourceRows.map((r) => [r.code, r.amount]))
  return {
    idempotent: false,
    skill: {
      ...toPlayerSkillView(skill, levels, nextLevel, variables, balance),
      unlockedAt: new Date().toISOString(),
    },
    resources: resourceRows.map((r) => ({ code: r.code, amount: r.amount })),
  }
}

/** 升级技能：幂等键 + 行锁 + 条件扣费 */
export async function upgradeSkill(
  db: Database,
  userId: string,
  idempotencyKey: string,
  skillCode: string,
): Promise<{ replay: boolean; value: SkillUpgradeResult }> {
  const { replay, value } = await withIdempotency(db, {
    userId,
    key: idempotencyKey,
    endpoint: 'POST /api/game/me/skills/:code/upgrade',
    request: { skillCode },
    handler: (tx) => runUpgrade(tx, userId, skillCode),
  })
  return { replay, value: replay ? { ...value, idempotent: true } : value }
}
