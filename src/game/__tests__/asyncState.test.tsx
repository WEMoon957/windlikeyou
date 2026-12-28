import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { GameEmpty, GameError, GameLoading } from '../components/AsyncState'
import { asyncErrorMessage } from '../hooks/useAsyncResource'

describe('asyncErrorMessage', () => {
  it('优先使用 Error.message，其次字符串，否则回落兜底文案', () => {
    expect(asyncErrorMessage(new Error('无法连接游戏服务'), '兜底')).toBe('无法连接游戏服务')
    expect(asyncErrorMessage('  服务繁忙  ', '兜底')).toBe('服务繁忙')
    expect(asyncErrorMessage(new Error('   '), '兜底')).toBe('兜底')
    expect(asyncErrorMessage(null, '兜底')).toBe('兜底')
  })
})

describe('统一异步状态组件', () => {
  it('加载态使用 status + aria-live，并展示提示文案', () => {
    const html = renderToStaticMarkup(<GameLoading label="正在读取章节…" hint="请稍候" />)
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-live="polite"')
    expect(html).toContain('正在读取章节…')
    expect(html).toContain('请稍候')
  })

  it('错误态使用 alert，展示错误信息与重试按钮', () => {
    const html = renderToStaticMarkup(
      <GameError title="读取云端数据失败" message="无法连接游戏服务，请检查网络后重试" onRetry={() => undefined} />,
    )
    expect(html).toContain('role="alert"')
    expect(html).toContain('读取云端数据失败')
    expect(html).toContain('无法连接游戏服务，请检查网络后重试')
    expect(html).toContain('>重试</button>')
  })

  it('错误态没有 onRetry 时不渲染空按钮；空态展示标题与说明', () => {
    const errorHtml = renderToStaticMarkup(<GameError title="读取失败" />)
    expect(errorHtml).not.toContain('<button')
    const emptyHtml = renderToStaticMarkup(<GameEmpty title="暂无已发布的章节" note="章节发布后会出现在这里。" />)
    expect(emptyHtml).toContain('暂无已发布的章节')
    expect(emptyHtml).toContain('章节发布后会出现在这里。')
  })
})
