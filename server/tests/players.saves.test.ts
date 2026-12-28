/** 存档、越权与注销：AC-01、AC-02、AC-10、AC-11 */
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

const guest = async (): Promise<TestClient> => {
  const c = createClient(ctx)
  expect((await c.request('POST', '/api/game/session')).status).toBe(200)
  return c
}

const advance = (c: TestClient, key: string, nodeId: string, action: Record<string, string>) =>
  c.request('POST', '/api/game/me/advance', {
    key,
    body: { chapterId: 'ch1', chapterVersion: 1, nodeId, action },
  })

const toMid = async (c: TestClient) => {
  expect((await advance(c, idemKey('s'), 'start', { type: 'continue' })).status).toBe(200)
}

const putSave = (c: TestClient, slot: number, key: string, body: unknown = {}) =>
  c.request('PUT', `/api/game/me/saves/${slot}`, { key, body })

const loadSave = (c: TestClient, slot: number, key: string) =>
  c.request('POST', `/api/game/me/saves/${slot}/load`, { key, body: {} })

const deleteSave = (c: TestClient, slot: number, key: string) =>
  c.request('DELETE', `/api/game/me/saves/${slot}`, { key })

describe('未登录与越权', () => {
  it('未登录访问 /me/* 一律返回 401（AC-01）', async () => {
    const c = createClient(ctx)
    for (const [method, path] of [
      ['GET', '/api/game/me/profile'],
      ['GET', '/api/game/me/saves'],
      ['GET', '/api/game/me/clues'],
      ['GET', '/api/game/me/relationships'],
      ['POST', '/api/game/me/advance'],
      ['POST', '/api/game/me/migration/preview'],
    ] as const) {
      const res =
        method === 'GET'
          ? await c.request(method, path, { anonymous: true })
          : await c.request(method, path, { anonymous: true, key: idemKey('x'), body: {} })
      expect(res.status).toBe(401)
      expect(errorCode(res)).toBe('AUTH_REQUIRED')
    }
  })

  it('用户 A 无法读取、覆盖或删除用户 B 的存档（AC-02）', async () => {
    const b = await guest()
    await toMid(b)
    expect((await putSave(b, 1, idemKey('b'), { name: 'B 的存档' })).status).toBe(200)

    const a = await guest()
    const list = await a.request('GET', '/api/game/me/saves')
    expect(list.body).toEqual([])
    expect((await loadSave(a, 1, idemKey('a'))).status).toBe(404)
    expect((await deleteSave(a, 1, idemKey('a'))).status).toBe(404)
    expect((await putSave(a, 1, idemKey('a'), { overwrite: true })).status).toBe(200)

    const bList = await b.request('GET', '/api/game/me/saves')
    expect(bList.body).toHaveLength(1)
    expect(bList.body[0].name).toBe('B 的存档')
  })
})

describe('存档读写', () => {
  it('写入绑定当前发布版本，默认不覆盖已有槽位（AC-10）', async () => {
    const c = await guest()
    await toMid(c)

    const created = await putSave(c, 1, idemKey('w'), { name: '第一章进度' })
    expect(created.status).toBe(200)
    expect(created.body).toMatchObject({
      slot: 1,
      name: '第一章进度',
      chapterId: 'ch1',
      chapterVersion: 1,
      nodeId: 'mid',
      variables: {},
      collectedClueIds: [],
    })

    const { rows } = await ctx.db.query<{ chapter_version: number; published: number }>(
      `SELECT v.chapter_version,
              (SELECT version FROM story_chapters WHERE code = 'ch1') AS published
       FROM save_versions v JOIN save_slots s ON s.id = v.save_id
       WHERE s.slot = 1 AND s.user_id = $1`,
      [(await c.request('POST', '/api/game/session')).body.guestId],
    )
    expect(rows[0].chapter_version).toBe(1)
    expect(rows[0].published).toBe(1)

    const conflict = await putSave(c, 1, idemKey('w'), { name: '再次写入' })
    expect(conflict.status).toBe(409)
    expect(errorCode(conflict)).toBe('SAVE_SLOT_CONFLICT')

    const overwritten = await putSave(c, 1, idemKey('w'), { name: '覆盖写入', overwrite: true })
    expect(overwritten.status).toBe(200)
    expect(overwritten.body.name).toBe('覆盖写入')
  })

  it('读取存档恢复档案并写入事件记录（AC-11）', async () => {
    const c = await guest()
    await toMid(c)
    expect((await putSave(c, 2, idemKey('l'), { name: '回到中段' })).status).toBe(200)
    expect((await advance(c, idemKey('l'), 'mid', { type: 'choice', targetId: 'ask' })).status).toBe(200)

    const before = (await c.request('GET', '/api/game/me/profile')).body
    expect(before.currentNodeId).toBe('ask')
    expect(before.variables.trust).toBe(10)

    const loaded = await loadSave(c, 2, idemKey('l'))
    expect(loaded.status).toBe(200)
    expect(loaded.body.contentUpdated).toBe(false)
    expect(loaded.body.cluesSkipped).toBe(0)

    const after = (await c.request('GET', '/api/game/me/profile')).body
    expect(after.currentNodeId).toBe('mid')
    expect(after.variables).toEqual({})
    expect(after.collectedClueIds).toEqual([])

    const { rows } = await ctx.db.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM player_event_records
       WHERE user_id = $1 AND action_type = 'load_save'`,
      [after.guestId],
    )
    expect(rows[0].n).toBe(1)
  })

  it('读取不存在的槽位返回 404', async () => {
    const c = await guest()
    const res = await loadSave(c, 3, idemKey('m'))
    expect(res.status).toBe(404)
    expect(errorCode(res)).toBe('NOT_FOUND')
  })

  it('删除存档连同历史版本一并清理，重复删除返回 404', async () => {
    const c = await guest()
    await toMid(c)
    const userId = (await c.request('POST', '/api/game/session')).body.guestId
    await putSave(c, 3, idemKey('d'))
    await putSave(c, 3, idemKey('d'), { overwrite: true })

    const deleted = await deleteSave(c, 3, idemKey('d'))
    expect(deleted.status).toBe(200)
    expect(deleted.body).toEqual({ deleted: true, slot: 3 })

    const slots = await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM save_slots WHERE user_id = $1', [userId])
    const versions = await ctx.db.query<{ n: number }>(
      'SELECT count(*)::int AS n FROM save_versions v JOIN save_slots s ON s.id = v.save_id WHERE s.user_id = $1',
      [userId],
    )
    expect(slots.rows[0].n).toBe(0)
    expect(versions.rows[0].n).toBe(0)

    const again = await deleteSave(c, 3, idemKey('d'))
    expect(again.status).toBe(404)
  })

  it('存档名去除控制字符并裁剪到 20 字', async () => {
    const c = await guest()
    await toMid(c)
    const res = await putSave(c, 1, idemKey('n'), { name: '  甲\u0000乙  ' })
    expect(res.body.name).toBe('甲乙')
    const long = await putSave(c, 1, idemKey('n'), { name: '一二三四五六七八九十一二三四五六七八九十', overwrite: true })
    expect([...long.body.name]).toHaveLength(20)
  })

  it('历史版本最多保留 20 个', async () => {
    const c = await guest()
    await toMid(c)
    const userId = (await c.request('POST', '/api/game/session')).body.guestId
    for (let i = 0; i < 22; i++) {
      const res = await putSave(c, 1, idemKey('v'), { overwrite: i > 0 })
      expect(res.status).toBe(200)
    }
    const { rows } = await ctx.db.query<{ n: number; max: number }>(
      `SELECT count(*)::int AS n, max(v.version_no) AS max
       FROM save_versions v JOIN save_slots s ON s.id = v.save_id WHERE s.user_id = $1`,
      [userId],
    )
    expect(rows[0].n).toBe(20)
    expect(rows[0].max).toBe(22)
  })
})

describe('内容更新后的存档', () => {
  const bumpToV2 = async (db: TestContext['db'], withNode: boolean) => {
    await db.query("UPDATE story_chapters SET version = 2, updated_at = now() WHERE code = 'ch1'")
    await db.query(
      `INSERT INTO chapter_versions (chapter_id, version, status)
       SELECT id, 2, 'published' FROM story_chapters WHERE code = 'ch1'`,
    )
    if (withNode) {
      await db.query(
        `INSERT INTO story_nodes (chapter_id, version, code, type, text, sort_order)
         SELECT id, 2, 'mid', 'dialogue', '新版本中段', 0 FROM story_chapters WHERE code = 'ch1'`,
      )
    }
  }

  it('节点仍存在时允许读取并提示内容已更新', async () => {
    const local = await createTestContext()
    try {
      const c = createClient(local)
      await c.request('POST', '/api/game/session')
      await toMid(c)
      await putSave(c, 1, idemKey('u'))
      await bumpToV2(local.db, true)

      const res = await loadSave(c, 1, idemKey('u'))
      expect(res.status).toBe(200)
      expect(res.body.contentUpdated).toBe(true)
      expect(res.body.save.chapterVersion).toBe(1)
      expect((await c.request('GET', '/api/game/me/profile')).body.currentNodeId).toBe('mid')
    } finally {
      await local.close()
    }
  }, 120_000)

  it('节点在新版本中已不存在时拒绝读取（SAVE_NODE_MISSING）', async () => {
    const local = await createTestContext()
    try {
      const c = createClient(local)
      await c.request('POST', '/api/game/session')
      await toMid(c)
      await putSave(c, 1, idemKey('u'))
      await bumpToV2(local.db, false)

      const res = await loadSave(c, 1, idemKey('u'))
      expect(res.status).toBe(409)
      expect(errorCode(res)).toBe('SAVE_NODE_MISSING')
    } finally {
      await local.close()
    }
  }, 120_000)

  it('玩家状态版本落后时拒绝存档（AC-10）', async () => {
    const local = await createTestContext()
    try {
      const c = createClient(local)
      await c.request('POST', '/api/game/session')
      await toMid(c)
      await bumpToV2(local.db, true)

      const res = await putSave(c, 1, idemKey('u'))
      expect(res.status).toBe(409)
      expect(errorCode(res)).toBe('STALE_CONTENT_VERSION')
    } finally {
      await local.close()
    }
  }, 120_000)
})

describe('注销与清除数据', () => {
  it('游客：清除全部数据并签发新的游客会话', async () => {
    const c = await guest()
    await toMid(c)
    await putSave(c, 1, idemKey('r'))
    const oldId = (await c.request('POST', '/api/game/session')).body.guestId
    const oldToken = c.token

    const res = await c.request('DELETE', '/api/game/me', { body: {} })
    expect(res.status).toBe(200)
    expect(res.body.guestId).not.toBe(oldId)

    const users = await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM users WHERE id = $1', [oldId])
    const saves = await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM save_slots WHERE user_id = $1', [oldId])
    expect(users.rows[0].n).toBe(0)
    expect(saves.rows[0].n).toBe(0)

    const stale = await createClient(ctx).request('GET', '/api/game/me/profile', {
      headers: { authorization: `Bearer ${oldToken}` },
    })
    expect(stale.status).toBe(401)
    expect((await c.request('GET', '/api/game/me/profile')).body.guestId).toBe(res.body.guestId)
  })

  it('账号：必须校验密码，注销后账号与数据全部删除', async () => {
    const email = 'bye@example.com'
    const c = createClient(ctx)
    await c.request('POST', '/api/game/auth/code', { body: { email, purpose: 'register' } })
    const registered = await c.request('POST', '/api/game/auth/register', {
      body: { email, password: 'passw0rd123', code: lastCode(ctx) },
    })
    expect(registered.status).toBe(200)
    const userId = registered.body.guestId

    const noPassword = await c.request('DELETE', '/api/game/me', { body: {} })
    expect(errorCode(noPassword)).toBe('VALIDATION_FAILED')
    const wrong = await c.request('DELETE', '/api/game/me', { body: { password: 'nope0000' } })
    expect(errorCode(wrong)).toBe('INVALID_CREDENTIALS')

    const ok = await c.request('DELETE', '/api/game/me', { body: { password: 'passw0rd123' } })
    expect(ok.status).toBe(204)
    const users = await ctx.db.query<{ n: number }>('SELECT count(*)::int AS n FROM users WHERE id = $1', [userId])
    expect(users.rows[0].n).toBe(0)
  })
})

describe('P0 存档读取与进度状态', () => {
  it('读取空存档会清空位置并清理 in_progress，之后仍可从入口重新开始', async () => {
    const c = await guest()
    const userId = (await c.request('POST', '/api/game/session')).body.guestId

    const empty = await putSave(c, 1, idemKey('empty'), { name: '空存档' })
    expect(empty.status).toBe(200)
    expect(empty.body).toMatchObject({ chapterId: null, nodeId: null })

    await toMid(c) // ch1 进行中，当前位置 mid
    const loaded = await loadSave(c, 1, idemKey('load-empty'))
    expect(loaded.status).toBe(200)

    const profile = (await c.request('GET', '/api/game/me/profile')).body
    expect(profile.currentChapterId).toBeNull()
    expect(profile.currentNodeId).toBeNull()

    const progress = await ctx.db.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM player_progress WHERE user_id = $1 AND status = 'in_progress'",
      [userId],
    )
    expect(progress.rows[0].n).toBe(0)

    // 旧实现会因 ch1 仍有 in_progress 记录而拒绝从入口重新开始
    const restart = await advance(c, idemKey('restart'), 'start', { type: 'continue' })
    expect(restart.status).toBe(200)
    expect(restart.body.node.id).toBe('mid')
    expect(restart.body.state).toMatchObject({ chapterId: 'ch1', chapterVersion: 1, nodeId: 'mid' })
  })

  it('读取已完成章节的结局存档保留 completed 状态，并且仍可从入口重玩', async () => {
    const c = await guest()
    const userId = (await c.request('POST', '/api/game/session')).body.guestId
    expect((await advance(c, idemKey('complete'), 'start', { type: 'continue' })).status).toBe(200)
    expect((await advance(c, idemKey('complete'), 'mid', { type: 'choice', targetId: 'ask' })).status).toBe(200)
    expect((await advance(c, idemKey('complete'), 'ask', { type: 'continue' })).status).toBe(200)
    expect((await advance(c, idemKey('complete'), 'mid', { type: 'interact', targetId: 'take' })).status).toBe(200)
    expect((await advance(c, idemKey('complete'), 'clue', { type: 'continue' })).status).toBe(200)
    const finished = await advance(c, idemKey('complete'), 'mid', { type: 'choice', targetId: 'leave' })
    expect(finished.status).toBe(200)
    expect(finished.body.node.id).toBe('end')

    expect((await putSave(c, 2, idemKey('end-save'), { name: '通关存档' })).status).toBe(200)
    const loaded = await loadSave(c, 2, idemKey('load-end'))
    expect(loaded.status).toBe(200)

    const progress = await ctx.db.query<{ status: string; last_node_id: string | null }>(
      `SELECT pp.status, pp.last_node_id FROM player_progress pp
       JOIN story_chapters c ON c.id = pp.chapter_id
       JOIN story_nodes n ON n.id = pp.last_node_id
       WHERE pp.user_id = $1 AND c.code = 'ch1' AND pp.chapter_version = 1 AND n.code = 'end'`,
      [userId],
    )
    expect(progress.rows[0]?.status).toBe('completed')

    const replay = await advance(c, idemKey('replay'), 'start', { type: 'continue' })
    expect(replay.status).toBe(200)
    expect(replay.body.node.id).toBe('mid')
  })

  it('并发读取两个不同存档不会把变量与位置混合成两个存档的并集', async () => {
    const c = await guest()
    await toMid(c) // slot1 快照：mid、无变量
    expect((await putSave(c, 1, idemKey('c1'), { name: '中段存档' })).status).toBe(200)

    expect((await advance(c, idemKey('c2'), 'mid', { type: 'choice', targetId: 'ask' })).status).toBe(200)
    expect((await putSave(c, 2, idemKey('c2'), { name: '询问后存档' })).status).toBe(200)

    const [r1, r2] = await Promise.all([
      loadSave(c, 1, idemKey('load-c1')),
      loadSave(c, 2, idemKey('load-c2')),
    ])
    expect(r1.status).toBe(200)
    expect(r2.status).toBe(200)

    const profile = (await c.request('GET', '/api/game/me/profile')).body
    const isSlot1 = profile.currentNodeId === 'mid' && profile.variables.trust === undefined
    const isSlot2 = profile.currentNodeId === 'ask' && profile.variables.trust === 10
    expect(isSlot1 || isSlot2).toBe(true)
  })
})
