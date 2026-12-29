/** 认证与会话：游客会话、邮箱验证码、注册、登录、登出、绑定、找回密码 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, createTestContext, errorCode, idemKey, lastCode } from './helpers'
import type { TestClient, TestContext } from './helpers'

let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
}, 120_000)

afterAll(async () => {
  await ctx.close()
})

const PASSWORD = 'passw0rd123'

const guest = async (): Promise<TestClient> => {
  const c = createClient(ctx)
  const res = await c.request('POST', '/api/game/session')
  expect(res.status).toBe(200)
  return c
}

const requestCode = async (email: string, purpose: 'register' | 'bind') => {
  const c = createClient(ctx)
  const res = await c.request('POST', '/api/game/auth/code', { body: { email, purpose } })
  expect(res.status).toBe(202)
  return res
}

const registerAccount = async (email: string): Promise<TestClient> => {
  await requestCode(email, 'register')
  const c = createClient(ctx)
  const res = await c.request('POST', '/api/game/auth/register', {
    body: { email, password: PASSWORD, code: lastCode(ctx) },
  })
  expect(res.status).toBe(200)
  return c
}

describe('游客会话', () => {
  it('首次进入签发 HttpOnly 会话 Cookie，重复调用返回同一主体', async () => {
    const c = createClient(ctx)
    const first = await c.request('POST', '/api/game/session')
    expect(first.status).toBe(200)
    expect(first.body.account).toBeNull()
    const cookie = first.headers.get('set-cookie') ?? ''
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('SameSite=Lax')
    expect(cookie).toContain('Path=/')

    const second = await c.request('POST', '/api/game/session')
    expect(second.body.guestId).toBe(first.body.guestId)
    expect(c.token).toBeTruthy()
  })

  it('Bearer 令牌可作为会话来源（独立 API 备用方案）', async () => {
    const c = await guest()
    const res = await createClient(ctx).request('GET', '/api/game/me/profile', {
      headers: { authorization: `Bearer ${c.token}` },
    })
    expect(res.status).toBe(200)
    expect(res.body.guestId).toBe((await c.request('POST', '/api/game/session')).body.guestId)
  })
})

describe('邮箱验证码', () => {
  it('发送成功只返回受理结果，验证码只出现在邮件里', async () => {
    const before = ctx.outbox.length
    const res = await requestCode('code-1@example.com', 'register')
    expect(res.body).toEqual({ sent: true, ttlMinutes: 15 })
    expect(ctx.outbox.length).toBe(before + 1)
    expect(ctx.outbox[before].to).toBe('code-1@example.com')
    expect(lastCode(ctx)).toMatch(/^\d{6}$/)
  })

  it('60 秒内重复请求静默忽略，不重复发信', async () => {
    await requestCode('cooldown@example.com', 'register')
    const before = ctx.outbox.length
    await requestCode('cooldown@example.com', 'register')
    expect(ctx.outbox.length).toBe(before)
  })

  it('错误验证码累计到上限后，即使验证码正确也拒绝', async () => {
    const email = 'attempts@example.com'
    await requestCode(email, 'register')
    const code = lastCode(ctx)
    const c = createClient(ctx)
    for (let i = 0; i < 5; i++) {
      const res = await c.request('POST', '/api/game/auth/register', {
        body: { email, password: PASSWORD, code: '000000' },
      })
      expect(errorCode(res)).toBe('INVALID_CODE')
    }
    const res = await c.request('POST', '/api/game/auth/register', { body: { email, password: PASSWORD, code } })
    expect(errorCode(res)).toBe('INVALID_CODE')
  })
})

describe('注册与登录', () => {
  it('注册后直接登录为账号，且密码以 scrypt 哈希存储（AC-19）', async () => {
    const email = 'reg-1@example.com'
    const c = await registerAccount(email)
    const session = (await c.request('POST', '/api/game/session')).body
    expect(session.account.maskedEmail).toBe('r***1@example.com')
    expect(session.account.accountId).toBe(session.guestId)

    const { rows } = await ctx.db.query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE lower(email) = lower($1)',
      [email],
    )
    expect(rows[0].password_hash.startsWith('scrypt$32768$8$1$')).toBe(true)
    expect(rows[0].password_hash).not.toContain(PASSWORD)
  })

  it('已注册邮箱不再发放注册验证码，也不会产生第二个账号（防枚举）', async () => {
    const email = 'dup@example.com'
    await registerAccount(email)
    const before = ctx.outbox.length
    const res = await requestCode(email, 'register')
    expect(res.status).toBe(202)
    expect(ctx.outbox.length).toBe(before + 1)
    expect(ctx.outbox[before].subject).toContain('账号提示')
    expect(/\b\d{6}\b/.test(ctx.outbox[before].text)).toBe(false)

    const attempt = await createClient(ctx).request('POST', '/api/game/auth/register', {
      body: { email, password: PASSWORD, code: '123456' },
    })
    expect(errorCode(attempt)).toBe('INVALID_CODE')

    const { rows } = await ctx.db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM users WHERE lower(email) = lower($1) AND kind = 'account'",
      [email],
    )
    expect(rows[0].n).toBe(1)
  })

  it('已注册邮箱的通知邮件同样受 60 秒冷却限制，不会被反复轰炸', async () => {
    const email = 'notify-cooldown@example.com'
    await registerAccount(email)
    const before = ctx.outbox.length
    expect((await requestCode(email, 'register')).status).toBe(202)
    expect(ctx.outbox.length).toBe(before + 1)

    // 冷却期内再次请求：静默忽略，不发第二封
    expect((await requestCode(email, 'register')).status).toBe(202)
    expect(ctx.outbox.length).toBe(before + 1)
  })

  it('数据库唯一索引兜底：同一邮箱不能存在第二个账号', async () => {
    const email = 'unique@example.com'
    await registerAccount(email)
    await expect(
      ctx.db.query(
        `INSERT INTO users (kind, email, password_hash, email_verified_at)
         VALUES ('account', $1, 'scrypt$1$1$1$x$x', now())`,
        [email],
      ),
    ).rejects.toThrow()
  })

  it('弱密码与非法邮箱在校验阶段被拒绝', async () => {
    const c = createClient(ctx)
    const weak = await c.request('POST', '/api/game/auth/register', {
      body: { email: 'weak@example.com', password: 'short', code: '123456' },
    })
    expect(errorCode(weak)).toBe('VALIDATION_FAILED')
    const badMail = await c.request('POST', '/api/game/auth/code', { body: { email: 'not-an-email', purpose: 'register' } })
    expect(errorCode(badMail)).toBe('VALIDATION_FAILED')
  })

  it('登录不区分账号是否存在（AC-15），密码错误与账号不存在返回同一错误', async () => {
    const email = 'login-1@example.com'
    await registerAccount(email)

    const wrong = await createClient(ctx).request('POST', '/api/game/auth/login', {
      body: { email, password: 'wrongpass0' },
    })
    const missing = await createClient(ctx).request('POST', '/api/game/auth/login', {
      body: { email: 'nobody@example.com', password: PASSWORD },
    })
    expect(wrong.status).toBe(401)
    expect(missing.status).toBe(401)
    expect(errorCode(wrong)).toBe('INVALID_CREDENTIALS')
    expect(errorCode(missing)).toBe('INVALID_CREDENTIALS')
    expect(wrong.body.error.message).toBe(missing.body.error.message)

    const ok = await createClient(ctx).request('POST', '/api/game/auth/login', { body: { email, password: PASSWORD } })
    expect(ok.status).toBe(200)
    expect(ok.body.account.maskedEmail).toBe('l***1@example.com')
  })

  it('登出后原令牌立即失效', async () => {
    const c = await registerAccount('logout@example.com')
    const res = await c.request('POST', '/api/game/auth/logout')
    expect(res.status).toBe(204)
    const after = await createClient(ctx).request('GET', '/api/game/me/profile', {
      headers: { authorization: `Bearer ${c.token}` },
    })
    expect(after.status).toBe(401)
  })
})

describe('游客绑定账号', () => {
  it('原地升级为账号：同一 user_id，旧游客会话作废，云端数据保留', async () => {
    const c = await guest()
    const guestId = (await c.request('POST', '/api/game/session')).body.guestId
    const guestToken = c.token
    await requestCode('bind-1@example.com', 'bind')

    const res = await c.request('POST', '/api/game/session/bind', {
      key: idemKey('bind'),
      body: { email: 'bind-1@example.com', password: PASSWORD, code: lastCode(ctx) },
    })
    expect(res.status).toBe(200)
    expect(res.headers.get('x-idempotent-replay')).toBe('false')
    expect(res.body.guestId).toBe(guestId)
    expect(res.body.account.maskedEmail).toBe('b***1@example.com')

    // 旧游客令牌作废，新账号令牌可用，且主体 ID 不变
    const revoked = await createClient(ctx).request('GET', '/api/game/me/profile', {
      headers: { authorization: `Bearer ${guestToken}` },
    })
    expect(revoked.status).toBe(401)
    const current = await createClient(ctx).request('GET', '/api/game/me/profile', {
      headers: { authorization: `Bearer ${c.token}` },
    })
    expect(current.status).toBe(200)
    expect(current.body.guestId).toBe(guestId)
  })

  it('写接口缺少幂等键被拒绝', async () => {
    const c = await guest()
    const res = await c.request('POST', '/api/game/session/bind', {
      body: { email: 'nokey@example.com', password: PASSWORD, code: '123456' },
    })
    expect(errorCode(res)).toBe('IDEMPOTENCY_KEY_REQUIRED')
  })

  it('邮箱已注册时拒绝绑定，提示先登录再迁移', async () => {
    await registerAccount('taken@example.com')
    const c = await guest()
    await requestCode('taken@example.com', 'bind')
    const res = await c.request('POST', '/api/game/session/bind', {
      key: idemKey('bind'),
      body: { email: 'taken@example.com', password: PASSWORD, code: lastCode(ctx) },
    })
    expect(res.status).toBe(409)
    expect(errorCode(res)).toBe('EMAIL_IN_USE')
  })

  it('绑定幂等：响应缓存不含明文 token；旧会话响应丢失后可同键同请求体重放，且不重复消费验证码', async () => {
    const c = await guest()
    const guestId = (await c.request('POST', '/api/game/session')).body.guestId
    const oldGuestToken = c.token
    const email = 'bind-replay@example.com'
    await requestCode(email, 'bind')
    const bindCode = lastCode(ctx)

    const key = idemKey('bind-replay')
    const body = { email, password: PASSWORD, code: bindCode }
    const first = await c.request('POST', '/api/game/session/bind', { key, body })
    expect(first.status).toBe(200)
    expect(first.headers.get('x-idempotent-replay')).toBe('false')
    expect(first.body.guestId).toBe(guestId)
    const firstAccountToken = c.token
    expect(firstAccountToken).toBeTruthy()
    expect(firstAccountToken).not.toBe(oldGuestToken)

    // 幂等缓存只保存 SessionDto，不保存明文 token、密码或验证码
    const cached = await ctx.db.query<{
      response_body: { guestId: string; account: { accountId: string; maskedEmail: string }; token?: string }
      response_text: string
    }>(
      `SELECT response_body, response_body::text AS response_text
       FROM idempotency_keys WHERE user_id = $1 AND key = $2`,
      [guestId, key],
    )
    expect(cached.rows).toHaveLength(1)
    expect(cached.rows[0].response_body.guestId).toBe(guestId)
    expect(cached.rows[0].response_body.account.accountId).toBe(guestId)
    expect(cached.rows[0].response_body).not.toHaveProperty('token')
    expect(cached.rows[0].response_text).not.toContain(firstAccountToken as string)
    expect(cached.rows[0].response_text).not.toContain(bindCode)
    expect(cached.rows[0].response_text).not.toContain(PASSWORD)

    // 旧游客 token 已撤销
    const revoked = await createClient(ctx).request('GET', '/api/game/me/profile', {
      headers: { authorization: `Bearer ${oldGuestToken}` },
    })
    expect(revoked.status).toBe(401)

    // 模拟“首次响应丢失”：拿旧 token + 同 Idempotency-Key + 同请求体重试
    const retryClient = createClient(ctx)
    const replay = await retryClient.request('POST', '/api/game/session/bind', {
      key,
      body,
      headers: { authorization: `Bearer ${oldGuestToken}` },
    })
    expect(replay.status).toBe(200)
    expect(replay.headers.get('x-idempotent-replay')).toBe('true')
    expect(replay.body.guestId).toBe(guestId)
    expect(replay.body.account.accountId).toBe(guestId)
    expect(retryClient.token).toBeTruthy()
    expect(retryClient.token).not.toBe(oldGuestToken)
    // 重放签发的新账号会话可用，原首次账号会话未被误撤销
    expect((await retryClient.request('GET', '/api/game/me/profile')).body.guestId).toBe(guestId)
    const firstAccount = await createClient(ctx).request('GET', '/api/game/me/profile', {
      headers: { authorization: `Bearer ${firstAccountToken}` },
    })
    expect(firstAccount.status).toBe(200)

    // 旧 token 不能用于“新的绑定请求”：只有已完成的同键同请求体才允许重放
    const newBind = await createClient(ctx).request('POST', '/api/game/session/bind', {
      key: idemKey('bind-new'),
      body,
      headers: { authorization: `Bearer ${oldGuestToken}` },
    })
    expect(newBind.status).toBe(401)
    expect(errorCode(newBind)).toBe('AUTH_REQUIRED')

    // 已持有有效账号会话时同键同请求体重试同样重放
    const viaAccount = await c.request('POST', '/api/game/session/bind', { key, body })
    expect(viaAccount.status).toBe(200)
    expect(viaAccount.headers.get('x-idempotent-replay')).toBe('true')
    expect(viaAccount.body.guestId).toBe(guestId)
  })
})

describe('找回密码', () => {
  it('账号不存在也返回受理成功且不发信（AC-15）', async () => {
    const before = ctx.outbox.length
    const res = await createClient(ctx).request('POST', '/api/game/auth/password-reset/request', {
      body: { email: 'ghost@example.com' },
    })
    expect(res.status).toBe(202)
    expect(ctx.outbox.length).toBe(before)
  })

  it('重置密码后旧密码失效、全部会话被撤销', async () => {
    const email = 'reset@example.com'
    const c = await registerAccount(email)
    const oldToken = c.token

    await createClient(ctx).request('POST', '/api/game/auth/password-reset/request', { body: { email } })
    const code = lastCode(ctx)
    const res = await createClient(ctx).request('POST', '/api/game/auth/password-reset/confirm', {
      body: { email, code, newPassword: 'newpassw0rd' },
    })
    expect(res.status).toBe(200)

    const oldSession = await createClient(ctx).request('GET', '/api/game/me/profile', {
      headers: { authorization: `Bearer ${oldToken}` },
    })
    expect(oldSession.status).toBe(401)

    const oldLogin = await createClient(ctx).request('POST', '/api/game/auth/login', { body: { email, password: PASSWORD } })
    expect(errorCode(oldLogin)).toBe('INVALID_CREDENTIALS')
    const newLogin = await createClient(ctx).request('POST', '/api/game/auth/login', {
      body: { email, password: 'newpassw0rd' },
    })
    expect(newLogin.status).toBe(200)
  })
})

describe('日志脱敏（AC-18）', () => {
  it('日志中不出现密码、会话令牌与完整邮箱', async () => {
    const email = 'secret@example.com'
    const c = await registerAccount(email)
    const token = c.token ?? ''
    const dump = JSON.stringify(ctx.logs)
    expect(dump).not.toContain(PASSWORD)
    expect(dump).not.toContain(token)
    expect(dump).not.toContain(email)
  })
})
