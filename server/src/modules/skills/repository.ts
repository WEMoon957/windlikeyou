import type { Queryable } from '../../database/client'
import { STORY_SLUG } from '../../database/seedContent'
import type { ConditionRow } from '../advance/engine'

/** 技能内容行（story_skills + 归属人物） */
export interface SkillRow {
  id: string
  code: string
  title: string
  description: string
  kind: string
  resource_code: string
  unlock_hint: string
  power_variable: string
  damage_power_weight: number
  heal_power_weight: number
  character_code: string | null
}

/** 等级曲线行：cost 为升到该等级所需的资源 */
export interface SkillLevelRow {
  level: number
  damage: number
  heal: number
  cooldown: number
  cost: number
}

/** 玩家已获得的技能 */
export interface PlayerSkillRow {
  code: string
  level: number
  unlocked_at: Date
  upgraded_at: Date | null
}

export const SKILL_SELECT = `
  SELECT s.id, s.code, s.title, s.description, s.kind, s.resource_code, s.unlock_hint,
         s.power_variable, s.damage_power_weight, s.heal_power_weight,
         ch.code AS character_code
  FROM story_skills s
  JOIN stories st ON st.id = s.story_id AND st.slug = $1
  LEFT JOIN story_characters ch ON ch.id = s.character_id
  WHERE s.status = 'published' AND s.deleted_at IS NULL
  ORDER BY s.sort_order, s.code`

/** 已发布、未下架的技能 */
export async function listSkillRows(db: Queryable): Promise<SkillRow[]> {
  const { rows } = await db.query<SkillRow>(SKILL_SELECT, [STORY_SLUG])
  return rows
}

/** 等级曲线：key 为技能 id */
export async function listSkillLevels(
  db: Queryable,
  skillIds: string[],
): Promise<Map<string, SkillLevelRow[]>> {
  const levels = new Map<string, SkillLevelRow[]>()
  if (skillIds.length === 0) return levels
  const { rows } = await db.query<SkillLevelRow & { skill_id: string }>(
    `SELECT skill_id, level, damage, heal, cooldown, cost
     FROM story_skill_levels WHERE skill_id = ANY($1::uuid[]) ORDER BY skill_id, level`,
    [skillIds],
  )
  for (const row of rows) {
    const list = levels.get(row.skill_id) ?? []
    list.push({
      level: row.level,
      damage: row.damage,
      heal: row.heal,
      cooldown: row.cooldown,
      cost: row.cost,
    })
    levels.set(row.skill_id, list)
  }
  return levels
}

/** 技能解锁条件（story_conditions.owner_type = 'skill'）：key 为技能 id */
export async function listSkillConditions(
  db: Queryable,
  skillIds: string[],
): Promise<Map<string, ConditionRow[]>> {
  const conditions = new Map<string, ConditionRow[]>()
  if (skillIds.length === 0) return conditions
  const { rows } = await db.query<ConditionRow & { owner_id: string }>(
    `SELECT owner_id, kind, subject, operator, value FROM story_conditions
     WHERE owner_type = 'skill' AND owner_id = ANY($1::uuid[]) ORDER BY sort_order`,
    [skillIds],
  )
  for (const row of rows) {
    const list = conditions.get(row.owner_id) ?? []
    list.push({ kind: row.kind, subject: row.subject, operator: row.operator, value: row.value })
    conditions.set(row.owner_id, list)
  }
  return conditions
}

/** 玩家已获得的技能（含等级） */
export async function listPlayerSkillRows(db: Queryable, userId: string): Promise<PlayerSkillRow[]> {
  const { rows } = await db.query<PlayerSkillRow>(
    `SELECT s.code, ps.level, ps.unlocked_at, ps.upgraded_at
     FROM player_skills ps
     JOIN story_skills s ON s.id = ps.skill_id
     WHERE ps.user_id = $1
     ORDER BY ps.unlocked_at, s.code`,
    [userId],
  )
  return rows
}

/** 玩家资源余额 */
export async function listPlayerResourceRows(
  db: Queryable,
  userId: string,
): Promise<{ code: string; amount: number }[]> {
  const { rows } = await db.query<{ code: string; amount: number }>(
    'SELECT code, amount FROM player_resources WHERE user_id = $1 ORDER BY code',
    [userId],
  )
  return rows
}

/** 玩家变量：技能数值联动需要读取角色数值 */
export async function listPlayerVariables(
  db: Queryable,
  userId: string,
): Promise<Record<string, unknown>> {
  const { rows } = await db.query<{ key: string; value: unknown }>(
    'SELECT key, value FROM player_variables WHERE user_id = $1',
    [userId],
  )
  const variables: Record<string, unknown> = {}
  for (const row of rows) variables[row.key] = row.value
  return variables
}
