import type { HistoricalEvent } from '../history/types'

/**
 * 历史大事件：枫国世界的正式历史档案（作者在仓库内维护）。
 *
 * - local 模式直接读取这里；服务端种子（server/scripts/seed.ts）也以这份数据为唯一内容来源，
 *   通过 Vite SSR 加载后按 id 幂等写入 historical_events 表，不会重复导入；
 * - 新增一条事件 = 在数组里加一项（status: 'published' 才会公开）；正式发布后应永久留档；
 * - 尚未在正文中给出的世界观事实（宫名、规制、地理位置、参与人员、仪式细节等）不得擅自补写，
 *   可作文学化叙述，但必须与已知事实区分，必要时明言「史册未载」；
 * - 卷首插画：image 写相对站点根目录的路径（一事件一图，放在 public/images/history/），
 *   imageAlt 必填；画面同样不得把未载设定画成定论，需要说明的写进 imageCaption。
 */
export const historicalEvents: HistoricalEvent[] = [
  {
    id: 'milinna-palace-move',
    title: '芈琳娜乔迁新皇宫',
    eventDate: '2026-12-23',
    category: 'royal',
    importance: 'national_major',
    summary:
      '2026 年 12 月 23 日，芈琳娜正式乔迁新皇宫。\n\n自这一日起，这座新皇宫成为她新的居所与皇室活动中心，枫国皇室的生活也就此翻开新的一页。',
    content:
      '2026 年 12 月 23 日，芈琳娜正式乔迁新皇宫。\n\n史册所载，不过一行：某年某月某日，芈琳娜乔迁新皇宫。\n\n这一日的仪程、随行与贺仪，史册未载；新皇宫的宫名与规制，正文亦尚未述及。此处不作臆测，留待日后补录。\n\n所能确知的是，自这一日起，这座新皇宫成为芈琳娜新的居所与皇室活动中心。旧苑留在身后，新殿自此开门，枫国皇室的生活也就此翻开新的一页。',
    historicalSignificance:
      '新皇宫的启用不仅是一次居所的变迁，也是枫国皇室历史中的重要节点。\n\n一座宫殿落成易，载入史册难。宫名、规制与仪程都还空着，要等后来的日子一笔一笔补上；而芈琳娜在此处的起居、皇室在此处的活动，将成为未来枫国历史的重要见证。',
    image: 'images/history/milinna-palace-move.webp',
    imageAlt: '芈琳娜身着深紫宫装，侧身立于新皇宫敞开的宫门前，面向画面左侧；门内红枫掩映，远处层叠殿宇隐在晨雾中',
    imageCaption: '乔迁新皇宫 · 宫名、规制与仪程史册未载，画面据已知形象绘制，不作实指',
    relatedCharacters: [{ id: 'mi-linna', name: '芈琳娜' }],
    relatedEventIds: [],
    status: 'published',
    eventStatus: 'occurred',
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
]
