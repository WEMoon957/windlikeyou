/** 会话推进：服务端状态机、条件与效果、幂等（AC-03–AC-09） */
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

const guest = async (): Promise<TestClient> => {
  const c = createClient(ctx)
  expect((await c.request('POST', '/api/game/session')).status).toBe(200)
  return c
}

const body = (nodeId: string, action: { type: 'choice' | 'continue' | 'interact'; targetId?: string }) => ({
  chapterId: 'ch1',
  chapterVersion: 1,
  nodeId,
  action,
})

const advance = (c: TestClient, key: string, payload: unknown) =>
  c.request('POST', '/api/game/me/advance', { key, body: payload })

describe('推进状态机', () => {
  it('完整走通一章：条件拦截 → 发放线索 → 完成章节与结局', async () => {
    const c = await guest()

    const first = await advance(c, idemKey('a'), body('start', { type: 'continue' }))
    expect(first.status).toBe(200)
    expect(first.headers.get('x-idempotent-replay')).toBe('false')
    expect(first.body.node.id).toBe('mid')
    expect(first.body.state).toMatchObject({ chapterId: 'ch1', chapterVersion: 1, nodeId: 'mid' })
    const choices = first.body.node.choices
    expect(choices.map((x: any) => [x.id, x.available])).toEqual([
      ['ask', true],
      ['leave', false],
      ['take', true],
    ])

    // 条件不满足：既没有线索也没有 trust
    const blocked = await advance(c, idemKey('a'), body('mid', { type: 'choice', targetId: 'leave' }))
    expect(blocked.status).toBe(409)
    expect(errorCode(blocked)).toBe('CONDITION_NOT_MET')

    const asked = await advance(c, idemKey('a'), body('mid', { type: 'choice', targetId: 'ask' }))
    expect(asked.status).toBe(200)
    expect(asked.body.state.variables.trust).toBe(10)
    expect(asked.body.events).toContainEqual({ type: 'relationship_changed', characterId: 'char-a', kind: 'trust', delta: 150, value: 100 })
    const rel = (await c.request('GET', '/api/game/me/relationships')).body
    expect(rel).toEqual([{ characterId: 'char-a', kind: 'trust', value: 100 }])

    expect((await advance(c, idemKey('a'), body('ask', { type: 'continue' }))).body.node.id).toBe('mid')

    const took = await advance(c, idemKey('a'), body('mid', { type: 'interact', targetId: 'take' }))
    expect(took.body.node.id).toBe('clue')
    expect(took.body.events).toContainEqual({ type: 'clue_granted', clueId: 'clue-a' })
    expect(took.body.state.stats.cluesCollected).toBe(1)
    expect((await c.request('GET', '/api/game/me/clues')).body).toEqual({ clueIds: ['clue-a'] })

    const back = await advance(c, idemKey('a'), body('clue', { type: 'continue' }))
    expect(back.body.node.choices.find((x: any) => x.id === 'leave').available).toBe(true)

    const left = await advance(c, idemKey('a'), body('mid', { type: 'choice', targetId: 'leave' }))
    expect(left.body.node.id).toBe('end')
    expect(left.body.chapterCompleted).toBe(true)
    expect(left.body.ending).toMatchObject({ id: 'end-a', title: '结局甲' })
    expect(left.body.state.stats).toEqual({ cluesCollected: 1, endingsUnlocked: 1, chaptersCompleted: 1 })
    expect(left.body.state.variables.finished).toBe(true)

    const profile = (await c.request('GET', '/api/game/me/profile')).body
    expect(profile).toMatchObject({ currentChapterId: 'ch1', currentNodeId: 'end', collectedClueIds: ['clue-a'] })
  })

  it('章节进行中不能从入口重新开始；不可达节点被拒绝（AC-04）', async () => {
    const c = await guest()
    expect((await advance(c, idemKey('b'), body('start', { type: 'continue' }))).status).toBe(200)

    const restart = await advance(c, idemKey('b'), body('start', { type: 'continue' }))
    expect(restart.status).toBe(409)
    expect(errorCode(restart)).toBe('NODE_NOT_REACHABLE')

    const orphan = await advance(c, idemKey('b'), body('orphan', { type: 'continue' }))
    expect(errorCode(orphan)).toBe('NODE_NOT_REACHABLE')

    const otherChapter = await advance(c, idemKey('b'), {
      chapterId: 'ch2',
      chapterVersion: 1,
      nodeId: 'start',
      action: { type: 'continue' },
    })
    expect(errorCode(otherChapter)).toBe('CONTENT_NOT_PUBLISHED')
  })

  it('动作不属于该节点时拒绝（AC-05）', async () => {
    const c = await guest()
    await advance(c, idemKey('c'), body('start', { type: 'continue' }))

    const wrongType = await advance(c, idemKey('c'), body('mid', { type: 'continue' }))
    expect(wrongType.status).toBe(400)
    expect(errorCode(wrongType)).toBe('INVALID_ACTION')

    const unknownChoice = await advance(c, idemKey('c'), body('mid', { type: 'choice', targetId: 'nope' }))
    expect(errorCode(unknownChoice)).toBe('INVALID_ACTION')
  })

  it('请求体携带状态字段或身份字段一律拒绝（AC-03、AC-06）', async () => {
    const c = await guest()
    await advance(c, idemKey('d'), body('start', { type: 'continue' }))

    const withVariable = await advance(c, idemKey('d'), { ...body('mid', { type: 'choice', targetId: 'ask' }), variables: { trust: 99 } })
    expect(errorCode(withVariable)).toBe('VALIDATION_FAILED')

    const withClues = await advance(c, idemKey('d'), { ...body('mid', { type: 'choice', targetId: 'ask' }), collectedClueIds: ['clue-b'] })
    expect(errorCode(withClues)).toBe('VALIDATION_FAILED')

    const withUser = await advance(c, idemKey('d'), { ...body('mid', { type: 'choice', targetId: 'ask' }), user_id: '00000000-0000-4000-8000-000000000000' })
    expect(errorCode(withUser)).toBe('VALIDATION_FAILED')

    const withQuery = await c.request('POST', '/api/game/me/advance?userId=x', {
      key: idemKey('d'),
      body: body('mid', { type: 'choice', targetId: 'ask' }),
    })
    expect(errorCode(withQuery)).toBe('VALIDATION_FAILED')
  })

  it('写接口必须携带格式合法的幂等键', async () => {
    const c = await guest()
    const missing = await c.request('POST', '/api/game/me/advance', { body: body('start', { type: 'continue' }) })
    expect(errorCode(missing)).toBe('IDEMPOTENCY_KEY_REQUIRED')

    const bad = await advance(c, 'short', body('start', { type: 'continue' }))
    expect(errorCode(bad)).toBe('VALIDATION_FAILED')
  })

  it('同一幂等键重放不重复写入；同键不同请求体冲突（AC-07、AC-08）', async () => {
    const c = await guest()
    const key = idemKey('e')
    const first = await advance(c, key, body('start', { type: 'continue' }))
    const replay = await advance(c, key, body('start', { type: 'continue' }))
    expect(replay.headers.get('x-idempotent-replay')).toBe('true')
    expect(replay.body.idempotent).toBe(true)
    expect(replay.body.eventId).toBe(first.body.eventId)

    const { rows } = await ctx.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM player_event_records WHERE idempotency_key = $1',
      [key],
    )
    expect(rows[0].n).toBe(1)

    const conflict = await advance(c, key, body('mid', { type: 'choice', targetId: 'ask' }))
    expect(conflict.status).toBe(409)
    expect(errorCode(conflict)).toBe('IDEMPOTENCY_CONFLICT')
  })

  it('已发放的线索不会因为换了幂等键而重复发放（AC-07）', async () => {
    const c = await guest()
    await advance(c, idemKey('f'), body('start', { type: 'continue' }))
    await advance(c, idemKey('f'), body('mid', { type: 'interact', targetId: 'take' }))
    await advance(c, idemKey('f'), body('clue', { type: 'continue' }))

    const again = await advance(c, idemKey('f'), body('mid', { type: 'interact', targetId: 'take' }))
    expect(again.status).toBe(200)
    expect(again.body.events).not.toContainEqual({ type: 'clue_granted', clueId: 'clue-a' })

    const { rows } = await ctx.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM player_clues pc JOIN users u ON u.id = pc.user_id WHERE pc.user_id = $1',
      [(await c.request('POST', '/api/game/session')).body.guestId],
    )
    expect(rows[0].n).toBe(1)
  })

  it('章节节点列表附带每个出口的当前可用性', async () => {
    const c = await guest()
    const res = await c.request('GET', '/api/game/chapters/ch1/nodes')
    expect(res.status).toBe(200)
    expect(res.body.version).toBe(1)
    const mid = res.body.nodes.find((n: any) => n.id === 'mid')
    expect(mid.choices.find((x: any) => x.id === 'leave').available).toBe(false)
    expect(res.body.nodes.map((n: any) => n.id).sort()).toEqual(['ask', 'clue', 'end', 'mid', 'orphan', 'start'])
  })
})

describe('旧章节版本（AC-09）', () => {
  it('章节发布新版本后，旧版本提交返回 STALE_CONTENT_VERSION', async () => {
    const local = await createTestContext()
    try {
      await local.db.query('UPDATE story_chapters SET version = 2, updated_at = now() WHERE code = $1', ['ch1'])
      await local.db.query(
        `INSERT INTO chapter_versions (chapter_id, version, status)
         SELECT id, 2, 'published' FROM story_chapters WHERE code = 'ch1'`,
      )
      const c = createClient(local)
      await c.request('POST', '/api/game/session')
      const res = await c.request('POST', '/api/game/me/advance', {
        key: idemKey('g'),
        body: body('start', { type: 'continue' }),
      })
      expect(res.status).toBe(409)
      expect(errorCode(res)).toBe('STALE_CONTENT_VERSION')
      expect(res.body.error.details).toEqual({ currentVersion: 2 })
    } finally {
      await local.close()
    }
  }, 120_000)
})

describe('P0 多章节进度状态机', () => {
  it('在 ch1 中途切到 ch2 后，仍可回到 ch1 从入口重新进入而不是被历史 in_progress 锁死', async () => {
    // 把夹具中的 ch2 临时变为可玩章节（本章节测试位于文件末尾，不影响前面的“未开放章节”断言）
    await ctx.db.query("UPDATE story_chapters SET playable = true WHERE code = 'ch2'")
    const ch2 = (
      await ctx.db.query<{ id: string }>("SELECT id FROM story_chapters WHERE code = 'ch2'")
    ).rows[0]
    const start2 = (
      await ctx.db.query<{ id: string }>(
        `INSERT INTO story_nodes (chapter_id, version, code, type, text, is_entry, sort_order)
         VALUES ($1, 1, 'start2', 'narration', '第二章开场', true, 0) RETURNING id`,
        [ch2.id],
      )
    ).rows[0]
    const mid2 = (
      await ctx.db.query<{ id: string }>(
        `INSERT INTO story_nodes (chapter_id, version, code, type, text, is_entry, sort_order)
         VALUES ($1, 1, 'mid2', 'chapter_end', '第二章结束', false, 1) RETURNING id`,
        [ch2.id],
      )
    ).rows[0]
    await ctx.db.query(
      `INSERT INTO story_choices (node_id, kind, code, label, target_node_id, sort_order)
       VALUES ($1, 'next', 'go', '继续', $2, 0)`,
      [start2.id, mid2.id],
    )

    const c = await guest()
    // 1) ch1 进行中（start -> mid）
    expect((await advance(c, idemKey('ch'), body('start', { type: 'continue' }))).status).toBe(200)
    // 2) 切到 ch2 并从入口推进到终点；全局当前位置变为 ch2
    const inCh2 = await advance(c, idemKey('ch'), {
      chapterId: 'ch2',
      chapterVersion: 1,
      nodeId: 'start2',
      action: { type: 'continue' },
    })
    expect(inCh2.status).toBe(200)
    expect(inCh2.body.node.id).toBe('mid2')
    // 3) 回到 ch1 从入口继续：ch1 虽留有历史 in_progress，但当前位置在 ch2，不得锁死
    const backToCh1 = await advance(c, idemKey('ch'), body('start', { type: 'continue' }))
    expect(backToCh1.status).toBe(200)
    expect(backToCh1.body.node.id).toBe('mid')
    expect(backToCh1.body.state).toMatchObject({ chapterId: 'ch1', chapterVersion: 1, nodeId: 'mid' })

    // 同章进行中仍不能从入口重开（AC-04 保持成立）
    const restart = await advance(c, idemKey('ch'), body('start', { type: 'continue' }))
    expect(restart.status).toBe(409)
    expect(errorCode(restart)).toBe('NODE_NOT_REACHABLE')
  })
})
