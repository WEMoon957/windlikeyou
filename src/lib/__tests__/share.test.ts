import { describe, expect, it, vi } from 'vitest'
import { shareContent, shareText } from '../share'

const input = {
  title: '《枫国纪事》结局：枫落长安',
  text: '我在《枫国纪事》解锁了结局「枫落长安」，一起来看这段故事吧。',
  url: 'https://example.com/#/game/endings',
}

describe('shareText', () => {
  it('按标题、正文、链接顺序拼接，空行省略', () => {
    expect(shareText({ title: '标题', text: '正文', url: 'https://a.test' })).toBe('标题\n正文\nhttps://a.test')
    expect(shareText({ title: ' 标题 ', text: '', url: 'https://a.test' })).toBe('标题\nhttps://a.test')
  })
})

describe('shareContent', () => {
  it('优先使用 navigator.share，成功后不再走剪贴板', async () => {
    const share = vi.fn(async () => undefined)
    const clipboard = vi.fn(async (text: string) => {
      void text
    })

    const result = await shareContent(input, { share, clipboard })

    expect(result).toEqual({ method: 'web-share', ok: true })
    expect(share).toHaveBeenCalledTimes(1)
    expect(share).toHaveBeenCalledWith({ title: input.title, text: input.text, url: input.url })
    expect(clipboard).not.toHaveBeenCalled()
  })

  it('web-share 抛错时降级到 clipboard.writeText，复制文本包含标题、正文与链接', async () => {
    const share = vi.fn(async () => {
      throw new Error('user cancelled')
    })
    let copied = ''
    const clipboard = vi.fn(async (text: string) => {
      copied = text
    })

    const result = await shareContent(input, { share, clipboard })

    expect(result).toEqual({ method: 'clipboard', ok: true })
    expect(share).toHaveBeenCalledTimes(1)
    expect(clipboard).toHaveBeenCalledTimes(1)
    expect(copied).toContain(input.title)
    expect(copied).toContain(input.text)
    expect(copied).toContain(input.url)
  })

  it('web-share 不存在时直接走 clipboard；两者都失败时走 execCommand 降级', async () => {
    const clipboard = vi.fn(async () => {
      throw new Error('permission denied')
    })
    const fallbackCopy = vi.fn((text: string) => {
      expect(text).toContain(input.title)
      return true
    })

    const result = await shareContent(input, { share: null, clipboard, fallbackCopy })

    expect(result).toEqual({ method: 'clipboard', ok: true })
    expect(clipboard).toHaveBeenCalledTimes(1)
    expect(fallbackCopy).toHaveBeenCalledTimes(1)
  })

  it('全部方式失败时返回 manual，不抛错', async () => {
    const result = await shareContent(input, {
      share: null,
      clipboard: null,
      fallbackCopy: () => false,
    })
    expect(result).toEqual({ method: 'manual', ok: false })
  })

  it('execCommand 降级抛错时同样落到 manual', async () => {
    const result = await shareContent(input, {
      share: () => {
        throw new Error('boom')
      },
      clipboard: async () => {
        throw new Error('denied')
      },
      fallbackCopy: () => {
        throw new Error('exec failed')
      },
    })
    expect(result).toEqual({ method: 'manual', ok: false })
  })

  it('url 缺省时取注入的当前页面地址', async () => {
    let payload: { title: string; text: string; url: string } | null = null
    const result = await shareContent(
      { title: '标题', text: '正文' },
      {
        href: 'https://example.com/#/game/endings',
        share: (data) => {
          payload = data
        },
      },
    )

    expect(result).toEqual({ method: 'web-share', ok: true })
    expect(payload).toEqual({ title: '标题', text: '正文', url: 'https://example.com/#/game/endings' })
  })

  it('无浏览器能力且未注入依赖时返回 manual', async () => {
    const result = await shareContent(input)
    expect(result).toEqual({ method: 'manual', ok: false })
  })
})
