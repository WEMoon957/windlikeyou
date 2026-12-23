import type { HistoricalEvent } from '../history/types'

/**
 * 历史大事件：枫国世界的正式历史档案（作者在仓库内维护）。
 *
 * - local 模式直接读取这里；服务端种子（server/scripts/seed.ts）也以这份数据为唯一内容来源，
 *   通过 Vite SSR 加载后按 id 幂等写入 historical_events 表，不会重复导入；
 * - 新增一条事件 = 在数组里加一项（status: 'published' 才会公开）；正式发布后应永久留档；
 * - 尚未在正文中给出的世界观事实（宫名、规制、地理位置、参与人员、仪式细节等）不得擅自补写，
 *   可作文学化叙述，但必须与已知事实区分，必要时明言「史册未载」。
 */
export const historicalEvents: HistoricalEvent[] = [
  {
    id: 'milinna-palace-move',
    title: '芈琳娜乔迁新皇宫',
    eventDate: '2026-12-23',
    category: 'royal',
    importance: 'national_major',
    summary:
      '2026 年 12 月 23 日，芈琳娜正式乔迁新皇宫。\n\n这座新皇宫将成为芈琳娜新的居所与皇室活动中心，也标志着枫国皇室生活开启了新的篇章。',
    content:
      '2026 年 12 月 23 日，芈琳娜正式乔迁新皇宫。\n\n这座新皇宫将成为芈琳娜新的居所与皇室活动中心，也标志着枫国皇室生活开启了新的篇章。\n\n史册所载，仅止于此日此事。新皇宫的宫名、规制与乔迁仪程，正文尚未述及，此处不作臆测，留待日后补录。',
    historicalSignificance:
      '新皇宫的启用不仅是一次居所的变迁，也是枫国皇室历史中的重要节点。\n\n自此，芈琳娜在新的宫殿开启新的生活，新的皇宫也将成为未来枫国历史的重要见证。',
    relatedCharacters: [{ id: 'mi-linna', name: '芈琳娜' }],
    relatedEventIds: [],
    status: 'published',
    eventStatus: 'occurred',
    createdAt: '2026-12-23T00:00:00.000Z',
    updatedAt: '2026-12-23T00:00:00.000Z',
  },
]
