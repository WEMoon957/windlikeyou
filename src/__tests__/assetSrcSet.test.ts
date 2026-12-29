import { describe, expect, it } from 'vitest'
import { assetSrcSet } from '../lib/asset'

describe('响应式图片 srcset', () => {
  it('横版图给出 960 与原图两档', () => {
    const set = assetSrcSet('images/scenes/home-maple.webp')
    expect(set).toContain('-960.webp 960w')
    expect(set).toContain('home-maple.webp 1920w')
  })

  it('人物立绘按竖版给出更小档位', () => {
    const set = assetSrcSet('images/characters/ruokui.webp')
    expect(set).toContain('-640.webp 640w')
    expect(set).toContain('-960.webp 960w')
    expect(set).toContain('ruokui.webp 1350w')
  })

  it('可以显式指定变体与原图宽度', () => {
    expect(assetSrcSet('images/events/new-year-hero.webp', { variants: [960], originalWidth: 1920 })).toBe(
      '/images/events/new-year-hero-960.webp 960w, /images/events/new-year-hero.webp 1920w',
    )
  })
})
