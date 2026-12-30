/**
 * 玩家技能 → 对决技能。
 * 技能数值（伤害 / 治疗 / 冷却）来自技能系统，已与角色数值联动；
 * 对决只按类型把它归入三招克制体系，不改任何规则数值。
 */
import type { PlayerSkill } from '../api/contract'
import type { BasicMove, BattleSkill } from './types'

/** 类型 → 归入招式：攻伐走抢攻、疗愈与守御走格挡、辅助走破防 */
const BASE_BY_KIND: Record<string, BasicMove> = {
  offense: 'attack',
  defense: 'guard',
  heal: 'guard',
  support: 'break',
}

export const toBattleSkill = (skill: PlayerSkill): BattleSkill => ({
  id: skill.skillId,
  name: skill.name,
  base: BASE_BY_KIND[skill.kind] ?? 'attack',
  damage: skill.damage,
  heal: skill.heal,
  cooldown: skill.cooldown,
})
