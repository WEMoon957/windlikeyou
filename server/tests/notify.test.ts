/** 章节更新邮件提醒：订阅 / 退订、群发范围、失败不中断、权限与审计 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { sendNotifyCampaign } from '../src/modules/notify/service'
import { createClient, createRoleClient, createTestContext, errorCode, lastCode } from './helpers'
import type { TestClient, TestContext } from './helpers'

let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
}, 120_000)

afterAll(async () => {
  await ctx.close()
})

const PASSWORD = 'passw0rd123'

const registerAccount = async (email: string): Promise<TestClient> => {
  const anon = createClient(ctx)
  expect((await anon.request('POST', '/api/game/auth/code', { body: { email, purpose: 'register' } })).status).toBe(202)
  const c = createClient(ctx)
  const res = await c.request('POST', '/api/game/auth/register', {
    body: { email, password: PASSWORD, code: lastCode(ctx) },
  })
  expect(res.status).toBe(200)
  return c
}

describe('订阅状态', () => {
  it('游客不支持订阅（没有邮箱），订阅接口拒绝', async () => {
    const guest = createClient(ctx)
    await guest.request('POST', '/api/game/session')
    const status = await guest.request('GET', '/api/game/me/notify')
    expect(status.status).toBe(200)
    expect(status.body).toEqual({ supported: false, subscribed: false, subscribedAt: null, maskedEmail: null })

    const denied = await guest.request('POST', '/api/game/me/notify/subscribe', { body: {} })
    expect(denied.status).toBe(403)
    expect(errorCode(denied)).toBe('FORBIDDEN')
  })

  it('账号可订阅 / 退订，重复订阅幂等，邮箱只回显脱敏值', async () => {
    const account = await registerAccount('reader-one@example.com')

    const before = await account.request('GET', '/api/game/me/notify')
    expect(before.body.supported).toBe(true)
    expect(before.body.subscribed).toBe(false)
    expect(before.body.maskedEmail).toBe('r***e@example.com')
    expect(JSON.stringify(before.body)).not.toContain('reader-one@example.com')

    const first = await account.request('POST', '/api/game/me/notify/subscribe', { body: {} })
    expect(first.body.subscribed).toBe(true)
    expect(first.body.subscribedAt).toBeTruthy()

    const again = await account.request('POST', '/api/game/me/notify/subscribe', { body: {} })
    expect(again.body.subscribedAt).toBe(first.body.subscribedAt)

    const off = await account.request('POST', '/api/game/me/notify/unsubscribe', { body: {} })
    expect(off.body.subscribed).toBe(false)
    expect(off.body.subscribedAt).toBeNull()
  })
})

describe('群发更新提醒', () => {
  it('只发给已订阅的有效账号；非管理员被拒；请求体不接受多余字段', async () => {
    const subscribed = await registerAccount('reader-two@example.com')
    await subscribed.request('POST', '/api/game/me/notify/subscribe', { body: {} })
    await registerAccount('reader-three@example.com') // 未订阅

    const player = await registerAccount('reader-four@example.com')
    const forbidden = await player.request('POST', '/api/game/admin/notify', {
      body: { subject: '新章节上线', body: '第四章已开放' },
    })
    expect(forbidden.status).toBe(403)

    const admin = await createRoleClient(ctx, 'admin')
    const invalid = await admin.request('POST', '/api/game/admin/notify', {
      body: { subject: '新章节上线', body: '第四章已开放', userId: 'x' },
    })
    expect(invalid.status).toBe(400)

    const before = ctx.outbox.length
    const res = await admin.request('POST', '/api/game/admin/notify', {
      body: { chapterCode: 'game-4', subject: '新章节上线', body: '第四章已开放' },
    })
    expect(res.status).toBe(201)
    expect(res.body).toMatchObject({ recipients: 1, sent: 1, failed: 0 })

    const mail = ctx.outbox[ctx.outbox.length - 1]
    expect(ctx.outbox.length).toBe(before + 1)
    expect(mail.to).toBe('reader-two@example.com')
    expect(mail.subject).toBe('新章节上线')
    expect(mail.text).toContain('第四章已开放')
    expect(mail.text).toContain('取消订阅')

    const campaign = await ctx.db.query<{ chapter_code: string | null; recipients: number; sent_count: number }>(
      'SELECT chapter_code, recipients, sent_count FROM notify_campaigns ORDER BY created_at DESC LIMIT 1',
    )
    expect(campaign.rows[0]).toMatchObject({ chapter_code: 'game-4', recipients: 1, sent_count: 1 })

    const audit = await ctx.db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM admin_audit_logs WHERE entity_type = 'notify_campaign'",
    )
    expect(audit.rows[0].n).toBe(1)
  })

  it('单个邮箱发送失败不影响其他人，失败数如实记录', async () => {
    await registerAccount('reader-five@example.com')
    const result = await sendNotifyCampaign(
      {
        db: ctx.db,
        config: ctx.config,
        logger: ctx.logger,
        mailer: {
          async send() {
            throw new Error('邮件网关不可用')
          },
        },
      },
      { chapterCode: null, subject: '更新提醒', body: '内容', actorUserId: (await createRoleClient(ctx, 'admin')).userId },
    )
    expect(result.recipients).toBeGreaterThan(0)
    expect(result.sent).toBe(0)
    expect(result.failed).toBe(result.recipients)
  })
})
