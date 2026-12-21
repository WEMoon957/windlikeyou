/** 本地数据迁移：预览 → 提交 → 状态（M-01–M-12） */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, createTestContext, errorCode, idemKey } from './helpers'
import type { TestClient, TestContext } from './helpers'

let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
}, 120_000)

afterAll(async () => {
  await ctx.close()
})

interface Payload {
  sourceGuestId: string
  profile: {
    collectedClueIds: string[]
    variables: Record<string, string | number | boolean>
    currentChapterId: string | null
    currentNodeId: string | null
  }
  saves: Array<{
    slot: number
    name: string
    chapterId: string | null
    nodeId: string | null
    variables: Record<string, string | number | boolean>
    collectedClueIds: string[]
  }>
}

const basePayload = (sourceGuestId: string): Payload => ({
  sourceGuestId,
  profile: {
    collectedClueIds: ['clue-a'],
    variables: { trust: 5 },
    currentChapterId: 'ch1',
    currentNodeId: 'mid',
  },
  saves: [
    {
      slot: 1,
      name: '本地存档',
      chapterId: 'ch1',
      nodeId: 'mid',
      variables: { trust: 5 },
      collectedClueIds: ['clue-b'],
    },
  ],
})

const guest = async (): Promise<TestClient> => {
  const c = createClient(ctx)
  expect((await c.request('POST', '/api/game/session')).status).toBe(200)
  return c
}

const preview = (c: TestClient, payload: unknown) =>
  c.request('POST', '/api/game/me/migration/preview', { body: payload })

const commit = async (
  c: TestClient,
  payload: Payload,
  options: { key?: string; conflictPolicy?: 'skip' | 'overwrite'; selections?: Array<{ slot: number; action: string }> } = {},
) => {
  const p = await preview(c, payload)
  expect(p.status).toBe(200)
  return c.request('POST', '/api/game/me/migration/commit', {
    key: options.key ?? idemKey('mig'),
    body: {
      idempotencyKey: p.body.idempotencyKey,
      conflictPolicy: options.conflictPolicy ?? 'skip',
      selections: options.selections ?? [],
      payload,
    },
  })
}

describe('迁移前置校验', () => {
  it('未登录调用迁移接口返回 401 且不产生写入（M-11）', async () => {
    const res = await createClient(ctx).request('POST', '/api/game/me/migration/preview', {
      anonymous: true,
      body: basePayload('g-aaaaaa-bbbbbb'),
    })
    expect(res.status).toBe(401)
    const { rows } = await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM migration_records')
    expect(rows[0].n).toBe(0)
  })

  it('请求携带身份字段被拒绝（M-12）', async () => {
    const c = await guest()
    const res = await preview(c, { ...basePayload('g-cccccc-dddddd'), userId: 'x' })
    expect(res.status).toBe(400)
    expect(errorCode(res)).toBe('VALIDATION_FAILED')
  })

  it('含未知字段、超限数据或非法变量名在预览阶段拒绝，不写库（M-07、M-10）', async () => {
    const c = await guest()
    const extraKey = await preview(c, { ...basePayload('g-eeeeee-ffffff'), qfRk: { 'qf-rk:progress': 1 } })
    expect(errorCode(extraKey)).toBe('VALIDATION_FAILED')

    const badVariable = basePayload('g-gggggg-hhhhhh')
    badVariable.profile.variables = { 'Bad Name': 1 }
    expect(errorCode(await preview(c, badVariable))).toBe('VALIDATION_FAILED')

    const tooManySaves = basePayload('g-iiiiii-jjjjjj')
    tooManySaves.saves = [1, 2, 3, 1].map((slot) => ({ ...tooManySaves.saves[0], slot }))
    expect(errorCode(await preview(c, tooManySaves))).toBe('VALIDATION_FAILED')

    const { rows } = await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM migration_records')
    expect(rows[0].n).toBe(0)
  })
})

describe('迁移提交', () => {
  it('云端为空时完整迁入线索、变量、位置与存档（M-01）', async () => {
    const c = await guest()
    const payload = basePayload('g-111111-222222')

    const p = await preview(c, payload)
    expect(p.body.accepted).toEqual({
      clues: ['clue-a'],
      saves: [1],
      variables: ['trust'],
      position: { chapterId: 'ch1', nodeId: 'mid' },
    })
    expect(p.body.rejected).toEqual([])
    expect(p.body.conflicts).toEqual([])

    const res = await commit(c, payload)
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('committed')
    expect(res.body.replayed).toBe(false)
    expect(res.body.result).toMatchObject({
      cluesGranted: 1,
      savesWritten: 1,
      conflictsSkipped: 0,
      overwrittenSlots: [],
      variablesWritten: 1,
      positionWritten: true,
    })

    const profile = (await c.request('GET', '/api/game/me/profile')).body
    expect(profile).toMatchObject({ currentChapterId: 'ch1', currentNodeId: 'mid', variables: { trust: 5 } })
    expect(profile.collectedClueIds).toEqual(['clue-a'])

    const saves = (await c.request('GET', '/api/game/me/saves')).body
    expect(saves).toHaveLength(1)
    expect(saves[0]).toMatchObject({ slot: 1, name: '本地存档', chapterVersion: 1, collectedClueIds: ['clue-b'] })

    const status = await c.request('GET', `/api/game/me/migration/${res.body.migrationId}`)
    expect(status.status).toBe(200)
    expect(status.body.status).toBe('committed')
    expect(status.body.result.cluesGranted).toBe(1)
  })

  it('同一份数据重复提交返回首次结果，不重复写入（M-02、M-09）', async () => {
    const c = await guest()
    const payload = basePayload('g-333333-444444')
    const key = idemKey('mig')
    const first = await commit(c, payload, { key })
    expect(first.body.replayed).toBe(false)

    const sameKey = await commit(c, payload, { key })
    expect(sameKey.headers.get('x-idempotent-replay')).toBe('true')
    expect(sameKey.body.migrationId).toBe(first.body.migrationId)

    const newKey = await commit(c, payload)
    expect(newKey.body.replayed).toBe(true)
    expect(newKey.body.migrationId).toBe(first.body.migrationId)

    const clues = await ctx.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM player_clues WHERE user_id = $1',
      [(await c.request('POST', '/api/game/session')).body.guestId],
    )
    expect(clues.rows[0].n).toBe(1)
  })

  it('本地数据变化后再次提交生成新幂等键，旧记录标记 superseded（M-03）', async () => {
    const c = await guest()
    const payload = basePayload('g-555555-666666')
    const first = await commit(c, payload)

    const changed = basePayload('g-555555-666666')
    changed.profile.collectedClueIds = ['clue-a', 'clue-b']
    const second = await commit(c, changed)
    expect(second.body.replayed).toBe(false)
    expect(second.body.migrationId).not.toBe(first.body.migrationId)
    expect(second.body.result.cluesGranted).toBe(1)

    const { rows } = await ctx.db.query<{ status: string }>('SELECT status FROM migration_records WHERE id = $1', [
      first.body.migrationId,
    ])
    expect(rows[0].status).toBe('superseded')
  })

  it('未知线索被丢弃并列入 rejected，其余正常迁移（M-06）', async () => {
    const c = await guest()
    const payload = basePayload('g-777777-888888')
    payload.profile.collectedClueIds = ['clue-a', 'clue-draft', 'no-such-clue']

    const p = await preview(c, payload)
    expect(p.body.accepted.clues).toEqual(['clue-a'])
    expect(p.body.rejected).toEqual([
      { path: 'profile.collectedClueIds[1]', reason: 'UNKNOWN_CLUE' },
      { path: 'profile.collectedClueIds[2]', reason: 'UNKNOWN_CLUE' },
    ])

    const res = await commit(c, payload)
    expect(res.body.result.cluesGranted).toBe(1)
    expect(res.body.result.rejected).toHaveLength(2)
  })

  it('未知章节与节点被拒绝并回落到空位置', async () => {
    const c = await guest()
    const payload = basePayload('g-999999-000000')
    payload.profile.currentChapterId = 'ch-none'
    payload.profile.currentNodeId = 'node-none'
    const p = await preview(c, payload)
    expect(p.body.accepted.position).toBeNull()
    expect(p.body.rejected).toEqual([{ path: 'profile.chapterId', reason: 'UNKNOWN_CHAPTER' }])
  })
})

const cloudSave = async (c: TestClient) => {
  expect(
    (
      await c.request('POST', '/api/game/me/advance', {
        key: idemKey('c'),
        body: { chapterId: 'ch1', chapterVersion: 1, nodeId: 'start', action: { type: 'continue' } },
      })
    ).status,
  ).toBe(200)
  expect((await c.request('PUT', '/api/game/me/saves/1', { key: idemKey('c'), body: { name: '云端存档' } })).status).toBe(200)
}

describe('迁移冲突', () => {
  it('云端槽位已占用时默认不覆盖（M-04）', async () => {
    const c = await guest()
    await cloudSave(c)
    const payload = basePayload('g-aaaaaa-111111')

    const p = await preview(c, payload)
    expect(p.body.conflicts).toContainEqual({
      type: 'SAVE_SLOT',
      slot: 1,
      cloud: { name: '云端存档', updatedAt: expect.any(String) },
    })

    const res = await commit(c, payload)
    expect(res.body.result).toMatchObject({ savesWritten: 0, conflictsSkipped: 1, overwrittenSlots: [] })
    const saves = (await c.request('GET', '/api/game/me/saves')).body
    expect(saves).toHaveLength(1)
    expect(saves[0].name).toBe('云端存档')
  })

  it('选择写入空槽位时不覆盖云端存档', async () => {
    const c = await guest()
    await cloudSave(c)
    const res = await commit(c, basePayload('g-bbbbbb-222222'), {
      selections: [{ slot: 1, action: 'write_empty_slot' }],
    })
    expect(res.body.result).toMatchObject({ savesWritten: 1, conflictsSkipped: 0, overwrittenSlots: [] })
    const saves = (await c.request('GET', '/api/game/me/saves')).body
    expect(saves.map((s: any) => s.slot).sort()).toEqual([1, 2])
    expect(saves.find((s: any) => s.slot === 1).name).toBe('云端存档')
  })

  it('显式覆盖需同时给出冲突策略与槽位选择，并写入审计（M-05）', async () => {
    const c = await guest()
    await cloudSave(c)
    const payload = basePayload('g-cccccc-333333')

    const refused = await commit(c, payload, { selections: [{ slot: 1, action: 'overwrite' }] })
    expect(refused.status).toBe(400)
    expect(errorCode(refused)).toBe('VALIDATION_FAILED')

    const res = await commit(c, payload, {
      conflictPolicy: 'overwrite',
      selections: [{ slot: 1, action: 'overwrite' }],
    })
    expect(res.status).toBe(200)
    expect(res.body.result).toMatchObject({ savesWritten: 1, overwrittenSlots: [1] })

    const saves = (await c.request('GET', '/api/game/me/saves')).body
    expect(saves[0].name).toBe('本地存档')

    const audit = await ctx.db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM admin_audit_logs WHERE action = 'migration_override'",
    )
    expect(audit.rows[0].n).toBeGreaterThan(0)
  })

  it('提交失败时整体回滚、记录 failed，且可重试（M-08）', async () => {
    const c = await guest()
    await cloudSave(c)
    const payload = basePayload('g-dddddd-444444')
    const userId = (await c.request('POST', '/api/game/session')).body.guestId

    // 覆盖云端存档但没有给出冲突策略 → 事务内抛错，整体回滚
    const failed = await commit(c, payload, { selections: [{ slot: 1, action: 'overwrite' }] })
    expect(failed.status).toBe(400)
    expect(errorCode(failed)).toBe('VALIDATION_FAILED')

    const clues = await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM player_clues WHERE user_id = $1', [userId])
    const saves = await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM save_slots WHERE user_id = $1', [userId])
    expect(clues.rows[0].n).toBe(0)
    expect(saves.rows[0].n).toBe(1)

    const records = await ctx.db.query<{ status: string; error_code: string | null }>(
      'SELECT status, error_code FROM migration_records WHERE user_id = $1',
      [userId],
    )
    expect(records.rows[0]).toMatchObject({ status: 'failed', error_code: 'VALIDATION_FAILED' })

    const retry = await commit(c, payload)
    expect(retry.status).toBe(200)
    expect(retry.body.result).toMatchObject({ cluesGranted: 1, conflictsSkipped: 1 })
  })

  it('其他用户无法读取别人的迁移记录', async () => {
    const owner = await guest()
    const res = await commit(owner, basePayload('g-eeeeee-555555'))
    const other = await guest()
    const status = await other.request('GET', `/api/game/me/migration/${res.body.migrationId}`)
    expect(status.status).toBe(404)
  })
})
