import { describe, expect, it } from 'vitest'
import { routeTitle } from '../components/RouteMeta'

describe('路由标题', () => {
  it('按路由给出可区分的标题，并保留站点后缀', () => {
    expect(routeTitle('/game/clues')).toBe('互动游戏 · 线索档案 · 秋枫若葵')
    expect(routeTitle('/game/story/game-2/play')).toBe('互动游戏 · 剧情主线 · 秋枫若葵')
    expect(routeTitle('/story/3')).toBe('故事 · 秋枫若葵')
    expect(routeTitle('/characters/li-junying')).toBe('人物志 · 秋枫若葵')
    expect(routeTitle('/ruyi')).toBe('如意坊 · 秋枫若葵')
  })

  it('未知路由回落到站点默认标题', () => {
    expect(routeTitle('/')).toBe('秋枫若葵 · 枫国纪事 · 如意坊')
    expect(routeTitle('/no-such-page')).toBe('秋枫若葵 · 枫国纪事 · 如意坊')
  })
})
