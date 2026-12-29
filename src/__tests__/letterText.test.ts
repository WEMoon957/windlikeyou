import { describe, expect, it } from 'vitest'
import { letterText } from '../lib/letterText'

describe('如意坊信件排版', () => {
  it('包含收件人、标题、正文、落款与日期', () => {
    const text = letterText({ to: '若葵', title: '新岁启封', body: '新岁安好。', from: '萧如玉', date: '2027年1月1日' })
    expect(text).toContain('致：若葵')
    expect(text).toContain('标题：新岁启封')
    expect(text).toContain('新岁安好。')
    expect(text).toContain('—— 萧如玉　顿首')
    expect(text).toContain('枫国 · 2027年1月1日')
  })

  it('没有落款时使用无名氏', () => {
    const text = letterText({ to: '苍', title: '无题', body: '正文', from: '', date: '2027年1月1日' })
    expect(text).toContain('—— 无名氏　顿首')
  })
})
