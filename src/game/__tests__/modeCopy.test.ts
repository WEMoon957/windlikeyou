import { describe, expect, it } from 'vitest'
import { gameModeCopy } from '../modeCopy'

describe('游戏模式文案', () => {
  it('HTTP 模式使用云端文案，不残留本地模式提示', () => {
    const copy = gameModeCopy('http')
    expect(copy.label).toBe('云端模式')
    expect(copy.phase).toBe('视觉小说样板 · 云端模式')
    expect(copy.playerIdLabel).toBe('玩家 ID（云端）')
    expect(copy.playerIdSource).toBe('服务端签发')
    expect(copy.loadErrorTitle).toBe('读取云端数据失败')
    expect(copy.notice).toContain('云端模式')
    expect(copy.notice).toContain('服务端')
    expect(copy.notice).not.toContain('本地模式')
    expect(copy.notice).not.toContain('本机浏览器')
  })

  it('本地模式保留本机存储提醒与本地错误标题', () => {
    const copy = gameModeCopy('local')
    expect(copy.label).toBe('本地模式')
    expect(copy.phase).toBe('视觉小说样板 · 本地模式')
    expect(copy.playerIdLabel).toBe('游客 ID（本地）')
    expect(copy.playerIdSource).toBe('仅存于本机')
    expect(copy.loadErrorTitle).toBe('读取本地数据失败')
    expect(copy.notice).toContain('清除浏览器数据即丢失')
  })
})
