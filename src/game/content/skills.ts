/**
 * 技能内容配置（数据驱动）。
 *
 * 技能通过剧情推进获得：完成特定任务（章节/线索）、达成关键剧情节点（unlock_skill 效果）
 * 或剧情变量达标（击败敌人等标记）后解锁，解锁条件与剧情条件同一套求值。
 *
 * 角色数值体系：技能的有效数值 = 等级基础值 + 角色数值 × 系数，
 * 其中角色数值取自玩家变量（player_variables）：
 *   - ruokui_trust：若葵与主角之间的信任；
 *   - resolve / caution：主角在查证过程中的决心与谨慎。
 * 派生值写入玩家变量（skill_<code>_damage 等），剧情条件可直接读取，实现双向联动。
 */
import type { StoryCondition } from './story/types'
import type { ContentStatus } from '../api/contract'

export type SkillKind = 'offense' | 'heal' | 'support'

/** 单个等级的数值配置：levels[0] 即 1 级 */
export interface SkillLevelConfig {
  /** 等级（从 1 开始） */
  level: number
  /** 伤害 */
  damage: number
  /** 治疗量 */
  heal: number
  /** 冷却（回合） */
  cooldown: number
  /** 升到该等级消耗的资源数量（1 级恒为 0） */
  cost: number
}

export interface SkillConfig {
  id: string
  name: string
  description: string
  /** 归属角色（角色数值体系的来源） */
  characterId: string
  kind: SkillKind
  /** 升级消耗的资源 */
  resourceCode: string
  /** 解锁条件（全部满足才解锁） */
  unlock: StoryCondition[]
  /** 解锁提示（玩家可见文案） */
  unlockHint: string
  /** 等级曲线：levels[0] 为 1 级 */
  levels: SkillLevelConfig[]
  /** 关联的角色数值变量（玩家变量 key） */
  powerVariable: string
  /** 每点角色数值带来的伤害加成 */
  damagePowerWeight: number
  /** 每点角色数值带来的治疗加成 */
  healPowerWeight: number
  /** 内容状态：仅 approved / published 可进入发布版本 */
  status: ContentStatus
}

export interface SkillResourceConfig {
  code: string
  name: string
  description: string
}

/** 升级资源：查证与推进剧情所得 */
export const skillResources: SkillResourceConfig[] = [
  { code: 'insight', name: '心得', description: '查证线索、推进剧情所得的心得，用于升级已获得的技能。' },
]

export const skills: SkillConfig[] = [
  {
    id: 'ruokui_silver_needle',
    name: '银针渡厄',
    description:
      '以银针封住经脉里的邪气，替人挡下一次凶险。若葵下针越稳，伤害越高；针法也随她与李俊颖之间的信任一同长进。',
    characterId: 'ruokui',
    kind: 'offense',
    resourceCode: 'insight',
    unlock: [
      { kind: 'variable', subject: 'wounded', operator: 'eq', value: true },
      { kind: 'has_clue', subject: 'clue-half-maple', operator: 'eq', value: true },
    ],
    unlockHint: '第二章《无声之城》中护住李俊颖的心脉、查明半片枫叶印记后领悟。',
    levels: [
      { level: 1, damage: 12, heal: 0, cooldown: 3, cost: 0 },
      { level: 2, damage: 18, heal: 0, cooldown: 2, cost: 3 },
      { level: 3, damage: 26, heal: 0, cooldown: 2, cost: 6 },
    ],
    powerVariable: 'ruokui_trust',
    damagePowerWeight: 5,
    healPowerWeight: 0,
    status: 'published',
  },
  {
    id: 'ruokui_qingling_pill',
    name: '清灵丹法',
    description:
      '以清灵丹压住体内黑气，替人续上一口气。药力越稳，治疗越足；配药的手法同样看若葵的信任与心性。',
    characterId: 'ruokui',
    kind: 'heal',
    resourceCode: 'insight',
    unlock: [{ kind: 'has_clue', subject: 'clue-qingling-dan', operator: 'eq', value: true }],
    unlockHint: '在第三章取得清灵丹之后领悟。',
    levels: [
      { level: 1, damage: 0, heal: 10, cooldown: 2, cost: 0 },
      { level: 2, damage: 0, heal: 16, cooldown: 2, cost: 4 },
      { level: 3, damage: 0, heal: 24, cooldown: 1, cost: 8 },
    ],
    powerVariable: 'ruokui_trust',
    damagePowerWeight: 0,
    healPowerWeight: 3,
    status: 'published',
  },
  {
    id: 'ruokui_qin_echo',
    name: '琴心通灵',
    description:
      '借一缕琴音引动灵力，替人挡住最凶的一次反噬。琴弦断过，心却未断；主角的决心越足，琴音越稳。',
    characterId: 'ruokui',
    kind: 'support',
    resourceCode: 'insight',
    // 不带解锁条件：只能由关键剧情节点的 unlock_skill 效果解锁
    unlock: [],
    unlockHint: '第三章《摘星台的琴》中，若葵的断弦与摘星台的琴共鸣后领悟。',
    levels: [
      { level: 1, damage: 6, heal: 4, cooldown: 4, cost: 0 },
      { level: 2, damage: 10, heal: 6, cooldown: 3, cost: 5 },
      { level: 3, damage: 15, heal: 9, cooldown: 2, cost: 10 },
    ],
    powerVariable: 'resolve',
    damagePowerWeight: 2,
    healPowerWeight: 1,
    status: 'published',
  },
]

/** 技能目录：按 id 查找 */
export const findSkill = (id: string): SkillConfig | undefined => skills.find((s) => s.id === id)

/** 资源目录：按 code 查找 */
export const findSkillResource = (code: string): SkillResourceConfig | undefined =>
  skillResources.find((r) => r.code === code)
