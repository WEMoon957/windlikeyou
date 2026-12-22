/**
 * 节日活动：由开发者在仓库内维护。
 *
 * 新增一个节日 = 在 festivalEvents 里加一项，并在 public/images/events/ 放好配图。
 * 展示窗口按每年循环（window.from / window.to 为 MM-DD），页面按当前日期自动判定
 * 「正在进行 / 即将到来 / 已结束」，不需要为每一年改代码。
 *
 * 说明：solstice 是数九的起点（冬至当天）。冬至在 12 月 21 日或 22 日，
 * 跨年会有一天的偏差，开发者可按当年实际日期调整这一项。
 */

export interface FestivalFact {
  label: string
  value: string
}

export interface FestivalDraw {
  /** 签名，如「一九」 */
  label: string
  /** 消寒图旧例口诀 */
  verse: string
  /** 枫国祝语 */
  wish: string
}

export interface FestivalGame {
  title: string
  desc: string
  action: string
  /** 签池：每一九一支 */
  draws: FestivalDraw[]
}

export interface FestivalLetter {
  title: string
  desc: string
  action: string
  /** 预填到如意坊的字段 */
  prefill: {
    to?: string
    title: string
    body: string
  }
}

export interface FestivalEvent {
  /** 唯一标识，同时用于本地存储键 */
  id: string
  /** 节日名 */
  name: string
  /** 页面小标 */
  kicker: string
  /** 活动主题 */
  title: string
  /** 展示窗口（每年循环，MM-DD） */
  window: { from: string; to: string }
  /** 数九起点（MM-DD）；不填则不启用数九玩法 */
  solstice?: string
  /** 头图（相对站点根目录） */
  image: string
  imageAlt: string
  /** 活动正文 */
  paragraphs: string[]
  /** 节气小知识 */
  facts: FestivalFact[]
  /** 站内小玩法 */
  game?: FestivalGame
  /** 写信玩法：跳转如意坊并预填 */
  letter?: FestivalLetter
}

export const festivalEvents: FestivalEvent[] = [
  {
    id: 'dongzhi',
    name: '冬至',
    kicker: '二十四节气 · 一岁将尽',
    title: '数九 · 送暖',
    window: { from: '12-18', to: '12-26' },
    solstice: '12-21',
    image: 'images/events/dongzhi-hero.svg',
    imageAlt: '冬至夜的枫国王城：覆雪的宫檐下挂着成排红灯笼，长街空寂，远处层叠的楼阁隐在云雾里',
    paragraphs: [
      '冬至是枫国一年里最长的夜。此后白昼一日短过一日，短到连正午的日光都像只肯在檐角停一停。',
      '老话说冬至逢壬数九。从这一天起数八十一天，九九八十一天，冬天才算数完。枫国的孩子会在东墙上画九枝梅，每过一日添一瓣；画到第九枝的时候，春天就该来了。',
      '如意坊的青灯在冬至这日点得最久。若葵说，越是长夜，越要有人肯替你留一盏——哪怕只留到天亮。',
    ],
    facts: [
      { label: '节气', value: '二十四节气之第二十二' },
      { label: '三候', value: '蚯蚓结 · 麋角解 · 水泉动' },
      { label: '数九', value: '冬至起数九，计八十一天' },
      { label: '食', value: '南汤圆，北饺子；枫国只煮一碗热的' },
    ],
    game: {
      title: '抽一支消寒签',
      desc: '自冬至起数九，每日一签。签有九支，一九一签，九九八十一日才见得完。抽过的签留在这台设备上——集齐九支，这一冬就算数完了。',
      action: '抽今日的签',
      draws: [
        { label: '一九', verse: '一九二九不出手', wish: '愿你的炉子一直热着，有人替你添炭。' },
        { label: '二九', verse: '三九四九冰上走', wish: '愿你今年要等的那个人，也在等你。' },
        { label: '三九', verse: '五九六九沿河看柳', wish: '愿冷不冷到心里，热不热得长久。' },
        { label: '四九', verse: '七九河开', wish: '愿河开那日，有人肯陪你走一段。' },
        { label: '五九', verse: '八九雁来', wish: '愿你抬头时，看见的是要来的春天。' },
        { label: '六九', verse: '九九加一九', wish: '愿所有难熬的事，都只留在屋外。' },
        { label: '七九', verse: '泥润霜消', wish: '愿你翻过这一页，前面就是春天。' },
        { label: '八九', verse: '雁已北归，梅花未动', wish: '愿你走过的长夜，都记得有灯。' },
        { label: '九九', verse: '耕牛遍地走', wish: '愿此去经年，皆是坦途。' },
      ],
    },
    letter: {
      title: '给谁写一封暖帖',
      desc: '冬至这天，总有一句说不出口的话，想递到某个人手里。如意坊可以代写；落款写不写都行，信会留在这台设备上。',
      action: '去如意坊写一封',
      prefill: {
        to: '若葵',
        title: '冬至暖帖',
        body: '冬至安康。\n\n这一日昼最短，夜最长。我想说的都折在这封信里了，也不知你几时拆。\n\n——',
      },
    },
  },
]

/** 活动在本地存储中的键（与站点既有 qf-rk: 前缀一致，与游戏数据 qf-game: 隔离） */
export const festivalStorageKey = (eventId: string): string => `qf-rk:event:${eventId}`
