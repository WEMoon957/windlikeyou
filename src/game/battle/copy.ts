/**
 * 对决的界面文案：招式、意图预告、回合旁白。
 * 招式克制关系只在这里解释一次，规则本身在 rules.ts。
 */
import type { ClashOutcome, MoveId } from './types'

export interface MoveCopy {
  /** 按钮主字 */
  label: string
  /** 招式名 */
  name: string
  /** 按钮下方的一行克制提示 */
  hint: string
}

export const MOVE_COPY: Record<MoveId, MoveCopy> = {
  attack: { label: '攻', name: '抢攻', hint: '克 破' },
  guard: { label: '守', name: '格挡', hint: '克 攻' },
  break: { label: '破', name: '破防', hint: '克 守' },
  ultimate: { label: '绝', name: '绝技', hint: '克 攻 / 破，惧 守' },
}

/** 敌方意图预告（可能是虚招） */
export const PREVIEW_COPY: Record<MoveId, string> = {
  attack: '身形前倾，似要抢攻',
  guard: '收势护身，似在守备',
  break: '沉肩蓄力，似要重击',
  ultimate: '气势已满——杀招将至',
}

export const RULES_COPY = [
  '攻破守 · 守克攻 · 破克守',
  '赢一次交手气势 +1，输一次清零',
  '气势蓄满可施展绝技，用掉即清空',
]

/** 技能发动的补充旁白：没有用技能时为空 */
function skillLine(clash: ClashOutcome): string {
  if (!clash.skill) return ''
  const parts: string[] = []
  if (clash.winner === 'player' && clash.damageToEnemy > 0) parts.push('追加伤害')
  const heal = clash.healToPlayer ?? 0
  if (heal > 0) parts.push(`恢复 ${heal} 点气血`)
  return parts.length > 0 ? `「${clash.skill.name}」发动：${parts.join('，')}。` : `「${clash.skill.name}」发动。`
}

/** 一回合交手的旁白 */
export function describeClash(clash: ClashOutcome, playerMove: MoveId, enemyMove: MoveId): string {
  const skill = skillLine(clash)
  return `${baseClashLine(clash, playerMove, enemyMove)}${skill}`
}

function baseClashLine(clash: ClashOutcome, playerMove: MoveId, enemyMove: MoveId): string {
  if (clash.ultimate === 'both') return '绝技与杀招正面相撞，气浪炸开，双方俱伤。'
  if (clash.ultimate === 'player') {
    return clash.parried ? '绝技被对方稳稳挡下，反震之力倒涌而回。' : '绝技倾泻而出，对方避无可避。'
  }
  if (clash.ultimate === 'enemy') {
    return clash.parried ? '你架住了对方的杀招，顺势反击。' : '杀招及身，你被震得连退数步。'
  }
  if (clash.winner === 'player') {
    if (playerMove === 'attack') return '你抢攻在前，打断了对方的蓄力。'
    if (playerMove === 'guard') return '你格开这一击，顺势反击。'
    return '你一记重击破开了对方的守势。'
  }
  if (clash.winner === 'enemy') {
    if (enemyMove === 'attack') return '对方抢攻在前，打断了你的蓄力。'
    if (enemyMove === 'guard') return '对方格开你的招式，顺势反击。'
    return '对方一记重击破开了你的守势。'
  }
  if (playerMove === 'attack') return '刀锋相撞，双方各退半步。'
  if (playerMove === 'break') return '硬碰硬，两败俱伤。'
  return '双方对峙，谁也没有先动。'
}
