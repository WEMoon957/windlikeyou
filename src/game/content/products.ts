/**
 * 商品目录（数据驱动）：本地模式与服务端种子共用同一份，价格以「分」为单位。
 *
 * 定价目前是**假设值**，用途是验证「看到付费墙 → 发起支付 → 支付成功」这条链路能否跑通，
 * 以及在接入支付渠道前先测出真实需求；正式定价必须按转化数据调整（见 docs/commercialization.md）。
 *
 * 状态约定：
 * - published：上架。是否真的能买，还取决于支付渠道是否接入
 *   （PAYMENT_PROVIDER=none 时下单接口返回 PAYMENT_UNAVAILABLE，界面明确提示「支付渠道尚未接入」）。
 * - draft：暂不上架。第四至第六章的互动内容尚未改编完成，会员权益目前也没有可交付的内容，
 *   因此保持 draft —— 绝不出现「付了钱却买不到东西」。
 * - 上架只需把 status 改为 published 并重新执行 `npm run server:seed`；下架同理。
 */
import type { ContentStatus } from '../api/contract'

export type ProductKind = 'chapter' | 'membership' | 'support'

export interface ProductConfig {
  code: string
  kind: ProductKind
  name: string
  description: string
  /** 价格（分） */
  priceCents: number
  currency: 'CNY'
  /** kind=chapter：解锁的互动章节 id（game-N） */
  chapterId?: string
  /** kind=membership：会员时长（天） */
  durationDays?: number
  status: ContentStatus
}

export const products: ProductConfig[] = [
  {
    code: 'support_small',
    kind: 'support',
    name: '支持创作 · 一盏青灯',
    description: '一次性支持《枫国纪事》的创作，获得「支持者」徽章。金额全部用于内容制作。',
    priceCents: 500,
    currency: 'CNY',
    status: 'published',
  },
  {
    code: 'support_medium',
    kind: 'support',
    name: '支持创作 · 一封长信',
    description: '一次性支持《枫国纪事》的创作，获得「支持者」徽章。金额全部用于内容制作。',
    priceCents: 1500,
    currency: 'CNY',
    status: 'published',
  },
  {
    code: 'support_large',
    kind: 'support',
    name: '支持创作 · 一张琴谱',
    description: '一次性支持《枫国纪事》的创作，获得「支持者」徽章。金额全部用于内容制作。',
    priceCents: 5000,
    currency: 'CNY',
    status: 'published',
  },
  {
    code: 'chapter_game_4',
    kind: 'chapter',
    name: '第四章《琴声之后》互动章节',
    description: '永久解锁第四章的互动剧情（内容改编完成后上架）。',
    priceCents: 1200,
    currency: 'CNY',
    chapterId: 'game-4',
    status: 'draft',
  },
  {
    code: 'chapter_game_5',
    kind: 'chapter',
    name: '第五章《枫影归途》互动章节',
    description: '永久解锁第五章的互动剧情（内容改编完成后上架）。',
    priceCents: 1200,
    currency: 'CNY',
    chapterId: 'game-5',
    status: 'draft',
  },
  {
    code: 'chapter_game_6',
    kind: 'chapter',
    name: '第六章《金笼里的密信》互动章节',
    description: '永久解锁第六章的互动剧情（内容改编完成后上架）。',
    priceCents: 1500,
    currency: 'CNY',
    chapterId: 'game-6',
    status: 'draft',
  },
  {
    code: 'membership_monthly',
    kind: 'membership',
    name: '会员 · 月卡',
    description: '30 天会员：畅玩全部付费章节，每日签到奖励翻倍。',
    priceCents: 1800,
    currency: 'CNY',
    durationDays: 30,
    status: 'draft',
  },
  {
    code: 'membership_quarterly',
    kind: 'membership',
    name: '会员 · 季卡',
    description: '90 天会员：畅玩全部付费章节，每日签到奖励翻倍。',
    priceCents: 4800,
    currency: 'CNY',
    durationDays: 90,
    status: 'draft',
  },
  {
    code: 'membership_yearly',
    kind: 'membership',
    name: '会员 · 年卡',
    description: '365 天会员：畅玩全部付费章节，每日签到奖励翻倍。',
    priceCents: 12800,
    currency: 'CNY',
    durationDays: 365,
    status: 'draft',
  },
]

export const findProduct = (code: string): ProductConfig | undefined => products.find((p) => p.code === code)

/** 某章节的在售商品：没有即免费 */
export const findChapterProduct = (chapterId: string): ProductConfig | undefined =>
  products.find((p) => p.kind === 'chapter' && p.chapterId === chapterId && p.status === 'published')

/** 价格展示：分 → 元（整数分不显示小数） */
export const formatPrice = (priceCents: number, currency = 'CNY'): string => {
  const yuan = priceCents / 100
  const text = Number.isInteger(yuan) ? String(yuan) : yuan.toFixed(2)
  return currency === 'CNY' ? `¥${text}` : `${text} ${currency}`
}
