/**
 * 技能数值引擎（纯函数）。
 * 与服务端 server/src/modules/skills/values.ts 语义一致：
 *   有效数值 = 等级基础值 + 角色数值 × 系数
 * 派生数值写入玩家变量（player_variables），剧情条件即可读取技能数值。
 */
import type { SkillConfig, SkillLevelConfig } from '../content/skills'

export type SkillScalar = string | number | boolean

/** 玩家变量 key 只允许小写字母、数字与下划线，派生值统一走下划线 */
export const SKILL_VARIABLE_PREFIX = 'skill_'

export const skillVariableKey = (code: string, field: 'damage' | 'heal' | 'cooldown' | 'level'): string =>
  `${SKILL_VARIABLE_PREFIX}${code}_${field}`

export interface SkillNumbers {
  damage: number
  heal: number
  cooldown: number
}

/** 等级对应的基础数值；等级缺失属于内容配置错误 */
export function skillLevelConfig(levels: SkillLevelConfig[], level: number): SkillLevelConfig {
  const found = levels.find((l) => l.level === level)
  if (!found) throw new Error(`内容配置错误：技能等级 ${level} 没有对应的数值配置`)
  return found
}

/** 角色数值：取玩家变量中的数值（缺省或非数值一律按 0 计） */
export function skillPower(variables: Record<string, SkillScalar>, key: string): number {
  if (!key) return 0
  const raw = variables[key]
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : 0
}

/** 指定等级下的有效数值（已与角色数值联动） */
export function skillNumbers(
  config: Pick<SkillConfig, 'levels' | 'powerVariable' | 'damagePowerWeight' | 'healPowerWeight'>,
  level: number,
  variables: Record<string, SkillScalar>,
): SkillNumbers {
  const base = skillLevelConfig(config.levels, level)
  const power = skillPower(variables, config.powerVariable)
  return {
    damage: base.damage + Math.floor(power * config.damagePowerWeight),
    heal: base.heal + Math.floor(power * config.healPowerWeight),
    cooldown: base.cooldown,
  }
}

/** 升到下一级需要的资源；已满级返回 null */
export function nextUpgradeCost(levels: SkillLevelConfig[], level: number): number | null {
  const next = levels.find((l) => l.level === level + 1)
  return next ? next.cost : null
}

/** 最高等级 */
export const maxSkillLevel = (levels: SkillLevelConfig[]): number =>
  levels.reduce((max, l) => Math.max(max, l.level), 1)

/**
 * 派生变量：解锁或升级后写入玩家变量，
 * 剧情条件即可用 variable + skill_<code>_damage 之类的 key 读取技能数值。
 */
export function skillVariables(
  config: Pick<SkillConfig, 'id' | 'levels' | 'powerVariable' | 'damagePowerWeight' | 'healPowerWeight'>,
  level: number,
  variables: Record<string, SkillScalar>,
): Record<string, number> {
  const numbers = skillNumbers(config, level, variables)
  return {
    [skillVariableKey(config.id, 'damage')]: numbers.damage,
    [skillVariableKey(config.id, 'heal')]: numbers.heal,
    [skillVariableKey(config.id, 'cooldown')]: numbers.cooldown,
    [skillVariableKey(config.id, 'level')]: level,
  }
}
