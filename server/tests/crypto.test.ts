/** 密码哈希与令牌工具：畸形输入必须 fail-closed */
import { describe, expect, it } from 'vitest'
import { hashPassword, maskEmail, newVerificationCode, sanitizeText, verifyPassword } from '../src/utils/crypto'

describe('密码哈希', () => {
  it('正确密码通过、错误密码拒绝', async () => {
    const stored = await hashPassword('passw0rd123')
    expect(await verifyPassword('passw0rd123', stored)).toBe(true)
    expect(await verifyPassword('passw0rd124', stored)).toBe(false)
  })

  it('同一密码两次哈希的盐不同但都能验证通过', async () => {
    const a = await hashPassword('same-password')
    const b = await hashPassword('same-password')
    expect(a).not.toBe(b)
    expect(await verifyPassword('same-password', a)).toBe(true)
    expect(await verifyPassword('same-password', b)).toBe(true)
  })

  it('摘要段为空的畸形哈希一律拒绝（不得放行任意密码）', async () => {
    const malformed = 'scrypt$32768$8$1$c2FsdA$'
    expect(await verifyPassword('anything', malformed)).toBe(false)
    expect(await verifyPassword('', malformed)).toBe(false)
  })

  it('盐为空的畸形哈希一律拒绝', async () => {
    const stored = await hashPassword('passw0rd123')
    const parts = stored.split('$')
    const emptySalt = parts[0] + "$" + parts[1] + "$" + parts[2] + "$" + parts[3] + "$" + "$" + parts[5]
    expect(await verifyPassword('passw0rd123', emptySalt)).toBe(false)
  })

  it('摘要被截断时拒绝（不得按摘要长度派生密钥）', async () => {
    const stored = await hashPassword('passw0rd123')
    const parts = stored.split('$')
    const truncated = parts[0] + "$" + parts[1] + "$" + parts[2] + "$" + parts[3] + "$" + parts[4] + "$" + parts[5].slice(0, 20)
    expect(await verifyPassword('passw0rd123', truncated)).toBe(false)
  })

  it('参数被篡改成超大值时拒绝且不会申请巨额内存', async () => {
    const stored = await hashPassword('passw0rd123')
    const parts = stored.split('$')
    const huge = 'scrypt$1073741824$8$1$' + parts[4] + '$' + parts[5]
    expect(await verifyPassword('passw0rd123', huge)).toBe(false)
  })

  it('格式完全不符的字符串一律拒绝', async () => {
    expect(await verifyPassword('x', '')).toBe(false)
    expect(await verifyPassword('x', 'not-scrypt')).toBe(false)
    expect(await verifyPassword('x', 'scrypt$32768$8$1$onlyfour')).toBe(false)
  })
})

describe('验证码与文本工具', () => {
  it('验证码是 6 位数字且不重复', () => {
    const codes = new Set<string>()
    for (let i = 0; i < 50; i++) {
      const code = newVerificationCode()
      expect(code).toMatch(/^\d{6}$/)
      codes.add(code)
    }
    expect(codes.size).toBeGreaterThan(45)
  })

  it('邮箱脱敏保留首尾字符', () => {
    expect(maskEmail('player@example.com')).toBe('p***r@example.com')
    expect(maskEmail('a@example.com')).toBe('a***@example.com')
    expect(maskEmail('not-an-email')).toBe('***')
  })

  it('自由文本去除控制字符并按字符数截断', () => {
    expect(sanitizeText('  落枫山\u0000调查前  ', 20)).toBe('落枫山调查前')
    expect([...sanitizeText('枫'.repeat(50), 10)]).toHaveLength(10)
  })
})
