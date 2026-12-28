/**
 * 作者内容管理：章节列表 / 更新、节点增删改、发布新版本、状态流转、审计日志，
 * 以及引擎对作者内容的读取（章节解锁条件、未过审节点）。
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, createRoleClient, createTestContext, errorCode, idemKey } from './helpers'
import type { TestClient, TestContext } from './helpers'

let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
}, 120_000)

afterAll(async () => {
  await ctx.close()
})

/** 新建一个草稿章节（version 1），供作者接口测试使用 */
async function createDraftChapter(code: string): Promise<void> {
  await ctx.db.query(
    `INSERT INTO story_chapters
       (story_id, code, number_label, title, status, version, playable, note, sort_order)
     SELECT id, $1, '第三章', '作者章节', 'draft', 1, false, '', 9 FROM stories WHERE slug = 'fengguo-jishi'`,
    [code],
  )
  await ctx.db.query(
    `INSERT INTO chapter_versions (chapter_id, version, status)
     SELECT id, 1, 'draft' FROM story_chapters WHERE code = $1`,
    [code],
  )
}

const upsertNode = (
  client: TestClient,
  chapterCode: string,
  body: Record<string, unknown>,
  key = idemKey('node'),
) => client.request('POST', `/api/game/author/chapters/${chapterCode}/nodes`, { key, body })

describe('作者内容管理', () => {
  it('未登录 401、玩家角色 403；章节列表含草稿与版本', async () => {
    const anonymous = await createClient(ctx).request('GET', '/api/game/author/chapters', { anonymous: true })
    expect(anonymous.status).toBe(401)
    expect(errorCode(anonymous)).toBe('AUTH_REQUIRED')

    const player = createClient(ctx)
    await player.request('POST', '/api/game/session')
    const forbidden = await player.request('GET', '/api/game/author/chapters')
    expect(forbidden.status).toBe(403)
    expect(errorCode(forbidden)).toBe('FORBIDDEN')

    const author = await createRoleClient(ctx, 'author')
    const res = await author.request('GET', '/api/game/author/chapters')
    expect(res.status).toBe(200)
    const ids = res.body.chapters.map((c: { id: string }) => c.id)
    expect(ids).toEqual(expect.arrayContaining(['ch1', 'ch2', 'ch-draft']))

    const draft = res.body.chapters.find((c: { id: string }) => c.id === 'ch-draft')
    expect(draft.status).toBe('draft')
    expect(draft.versions).toEqual([{ version: 1, status: 'draft', nodeCount: 0, publishedAt: null }])
    const published = res.body.chapters.find((c: { id: string }) => c.id === 'ch1')
    expect(published.versions).toEqual([
      { version: 1, status: 'published', nodeCount: 0, publishedAt: null },
    ])
  })

  it('更新章节元数据与解锁条件', async () => {
    const author = await createRoleClient(ctx, 'author')
    await createDraftChapter('ch-meta')

    const res = await author.request('PUT', '/api/game/author/chapters/ch-meta', {
      key: idemKey('put'),
      body: {
        title: '新标题',
        summary: '新简介',
        note: '备注',
        playable: true,
        coverAssetId: 'cover-meta',
        conditions: [{ kind: 'variable', subject: 'trust', operator: 'gte', value: 10 }],
      },
    })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      id: 'ch-meta',
      title: '新标题',
      summary: '新简介',
      note: '备注',
      playable: true,
      coverAssetId: 'cover-meta',
      conditions: [{ kind: 'variable', subject: 'trust', operator: 'gte', value: 10 }],
    })

    const conditions = await ctx.db.query<{ kind: string }>(
      `SELECT kind FROM story_conditions c JOIN story_chapters ch ON ch.id = c.owner_id
       WHERE c.owner_type = 'chapter' AND ch.code = 'ch-meta'`,
    )
    expect(conditions.rows).toEqual([{ kind: 'variable' }])

    const audit = await ctx.db.query<{ action: string }>(
      `SELECT action FROM admin_audit_logs WHERE entity_type = 'chapter' AND entity_id = 'ch-meta'`,
    )
    expect(audit.rows).toEqual([{ action: 'update' }])
  })

  it('在当前草稿版本新增或更新节点；同版本 code 唯一；出口目标必须在同章同版本', async () => {
    const author = await createRoleClient(ctx, 'author')
    await createDraftChapter('ch-nodes')

    // 目标节点尚不存在
    const missingTarget = await upsertNode(author, 'ch-nodes', {
      code: 'n1',
      type: 'narration',
      text: '开场',
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'n2' }],
    })
    expect(missingTarget.status).toBe(400)
    expect(errorCode(missingTarget)).toBe('VALIDATION_FAILED')
    expect(missingTarget.body.error.details.invalidTargets).toEqual(['n2'])

    // 目标在别的章节
    const crossChapter = await upsertNode(author, 'ch-nodes', {
      code: 'n1',
      type: 'narration',
      text: '开场',
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'mid' }],
    })
    expect(crossChapter.status).toBe(400)
    expect(errorCode(crossChapter)).toBe('VALIDATION_FAILED')

    const n2 = await upsertNode(author, 'ch-nodes', {
      code: 'n2',
      type: 'chapter_end',
      text: '结束',
      status: 'approved',
      effects: [{ kind: 'complete_chapter', subject: '' }],
    })
    expect(n2.status).toBe(200)
    expect(n2.body).toMatchObject({
      code: 'n2',
      status: 'approved',
      entry: false,
      effects: [{ kind: 'complete_chapter', subject: '', value: null }],
      choices: [],
    })

    const n1 = await upsertNode(author, 'ch-nodes', {
      code: 'n1',
      type: 'narration',
      text: '开场',
      entry: true,
      status: 'approved',
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'n2' }],
    })
    expect(n1.status).toBe(200)
    expect(n1.body).toMatchObject({
      code: 'n1',
      entry: true,
      status: 'approved',
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'n2', origin: 'canon', conditions: [], effects: [] }],
    })

    // 同 code 再次提交 = 更新，不新增行
    const again = await upsertNode(author, 'ch-nodes', {
      code: 'n1',
      type: 'narration',
      text: '开场（修订）',
      entry: true,
      status: 'approved',
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'n2' }],
    })
    expect(again.status).toBe(200)
    expect(again.body.text).toBe('开场（修订）')

    const count = await ctx.db.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM story_nodes n JOIN story_chapters c ON c.id = n.chapter_id
       WHERE c.code = 'ch-nodes' AND n.version = 1 AND n.code = 'n1'`,
    )
    expect(count.rows[0].count).toBe('1')

    const audit = await ctx.db.query<{ entity_id: string }>(
      `SELECT entity_id FROM admin_audit_logs WHERE entity_type = 'node' AND entity_id LIKE 'ch-nodes:%'
       ORDER BY created_at, id`,
    )
    expect(audit.rows.map((r) => r.entity_id)).toEqual(['ch-nodes:n2', 'ch-nodes:n1', 'ch-nodes:n1'])
  })

  it('未公开内容（游戏原创分支）缺省 pending_author，正史改编缺省 draft；不能直接标记 published', async () => {
    const author = await createRoleClient(ctx, 'author')
    await createDraftChapter('ch-default')

    const original = await upsertNode(author, 'ch-default', {
      code: 'o1',
      type: 'narration',
      text: '原创分支',
      origin: 'original',
    })
    expect(original.status).toBe(200)
    expect(original.body.status).toBe('pending_author')

    const canon = await upsertNode(author, 'ch-default', {
      code: 'c1',
      type: 'narration',
      text: '正史改编',
      origin: 'canon',
    })
    expect(canon.body.status).toBe('draft')

    const published = await upsertNode(author, 'ch-default', {
      code: 'p1',
      type: 'narration',
      text: '绕过审核',
      status: 'published',
    })
    expect(published.status).toBe(400)
    expect(errorCode(published)).toBe('VALIDATION_FAILED')
  })

  it('删除节点：被其他出口引用时拒绝，未被引用时可删除', async () => {
    const author = await createRoleClient(ctx, 'author')
    await createDraftChapter('ch-delete')
    await upsertNode(author, 'ch-delete', { code: 'end', type: 'chapter_end', text: '结束', status: 'approved' })
    await upsertNode(author, 'ch-delete', {
      code: 'open',
      type: 'narration',
      text: '开场',
      entry: true,
      status: 'approved',
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'end' }],
    })

    const referenced = await author.request('DELETE', '/api/game/author/chapters/ch-delete/nodes/end', {
      key: idemKey('del'),
    })
    expect(referenced.status).toBe(409)
    expect(errorCode(referenced)).toBe('NODE_REFERENCED')

    const deleted = await author.request('DELETE', '/api/game/author/chapters/ch-delete/nodes/open', {
      key: idemKey('del'),
    })
    expect(deleted.status).toBe(200)
    expect(deleted.body).toEqual({ deleted: true, code: 'open' })

    const left = await ctx.db.query<{ count: string }>(
      `SELECT count(*)::text AS count FROM story_nodes n JOIN story_chapters c ON c.id = n.chapter_id
       WHERE c.code = 'ch-delete' AND n.version = 1`,
    )
    expect(left.rows[0].count).toBe('1')
  })

  it('发布校验不通过时拒绝，并返回缺失资产清单；章节版本不变', async () => {
    const author = await createRoleClient(ctx, 'author')
    await createDraftChapter('ch-reject')
    await upsertNode(author, 'ch-reject', { code: 'end', type: 'chapter_end', text: '结束', status: 'approved' })
    await upsertNode(author, 'ch-reject', {
      code: 'open',
      type: 'narration',
      text: '开场',
      entry: true,
      status: 'pending_author',
      visual: { background: 'bg-ghost' },
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'end' }],
    })
    await upsertNode(author, 'ch-reject', { code: 'lost', type: 'narration', text: '不可达', status: 'approved' })

    const res = await author.request('POST', '/api/game/author/chapters/ch-reject/publish', {
      key: idemKey('pub'),
      body: {},
    })
    expect(res.status).toBe(422)
    expect(errorCode(res)).toBe('PUBLISH_REJECTED')
    expect(res.body.error.details.missingAssets).toEqual(['bg-ghost'])
    expect(res.body.error.details.errors).toEqual(
      expect.arrayContaining([expect.stringContaining('open'), expect.stringContaining('lost')]),
    )

    const chapter = await ctx.db.query<{ version: number; status: string }>(
      "SELECT version, status FROM story_chapters WHERE code = 'ch-reject'",
    )
    expect(chapter.rows[0]).toEqual({ version: 1, status: 'draft' })
  })

  it('发布通过：复制节点到 version+1，旧版本保留，写版本快照、发布记录与审计日志', async () => {
    const author = await createRoleClient(ctx, 'author')
    await createDraftChapter('ch-publish')

    await author.request('POST', '/api/game/author/assets', {
      key: idemKey('reg'),
      body: {
        assetId: 'bg-ok',
        assetType: 'background',
        name: '背景',
        description: '',
        filePath: 'game-assets/backgrounds/bg-ok.svg',
        width: 1280,
        height: 720,
        status: 'approved',
      },
    })

    await upsertNode(author, 'ch-publish', { code: 'end', type: 'chapter_end', text: '结束', status: 'approved' })
    await upsertNode(author, 'ch-publish', {
      code: 'open',
      type: 'narration',
      text: '开场',
      entry: true,
      status: 'approved',
      visual: { background: 'bg-ok' },
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'end' }],
    })

    const res = await author.request('POST', '/api/game/author/chapters/ch-publish/publish', {
      key: idemKey('pub'),
      body: { note: '首次发布' },
    })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ chapterId: 'ch-publish', version: 2, nodeCount: 2 })

    const nodes = await ctx.db.query<{ version: number; count: number }>(
      `SELECT n.version, count(*)::int AS count FROM story_nodes n JOIN story_chapters c ON c.id = n.chapter_id
       WHERE c.code = 'ch-publish' GROUP BY n.version ORDER BY n.version`,
    )
    expect(nodes.rows).toEqual([
      { version: 1, count: 2 },
      { version: 2, count: 2 },
    ])

    const chapter = await ctx.db.query<{
      status: string
      version: number
      playable: boolean
      published_at: Date | null
    }>("SELECT status, version, playable, published_at FROM story_chapters WHERE code = 'ch-publish'")
    expect(chapter.rows[0]).toMatchObject({ status: 'published', version: 2, playable: true })
    expect(chapter.rows[0].published_at).not.toBeNull()

    const versions = await ctx.db.query<{ version: number; status: string; node_count: number }>(
      `SELECT v.version, v.status, v.node_count FROM chapter_versions v JOIN story_chapters c ON c.id = v.chapter_id
       WHERE c.code = 'ch-publish' ORDER BY v.version`,
    )
    expect(versions.rows).toEqual([
      { version: 1, status: 'draft', node_count: 0 },
      { version: 2, status: 'published', node_count: 2 },
    ])

    const records = await ctx.db.query<{ entity_type: string; version: number; note: string | null }>(
      "SELECT entity_type, version, note FROM publish_records WHERE entity_id = 'ch-publish'",
    )
    expect(records.rows).toEqual([{ entity_type: 'chapter', version: 2, note: '首次发布' }])

    const audit = await ctx.db.query<{ action: string }>(
      `SELECT action FROM admin_audit_logs WHERE entity_type = 'chapter' AND entity_id = 'ch-publish'`,
    )
    expect(audit.rows.map((r) => r.action)).toContain('publish')
  })

  it('章节状态流转：draft → pending_author → approved；approved → published 必须通过发布校验并生成版本快照', async () => {
    const author = await createRoleClient(ctx, 'author')
    await createDraftChapter('ch-flow')

    const skipped = await author.request('POST', '/api/game/author/chapters/ch-flow/status', {
      key: idemKey('st'),
      body: { status: 'published' },
    })
    expect(skipped.status).toBe(400)
    expect(errorCode(skipped)).toBe('INVALID_STATUS_TRANSITION')

    for (const status of ['pending_author', 'approved']) {
      const res = await author.request('POST', '/api/game/author/chapters/ch-flow/status', {
        key: idemKey('st'),
        body: { status },
      })
      expect(res.status).toBe(200)
      expect(res.body.status).toBe(status)
    }

    // 空章节通过 status 发布：必须走发布校验被拒绝，不能只改 status 上线
    const rejected = await author.request('POST', '/api/game/author/chapters/ch-flow/status', {
      key: idemKey('st'),
      body: { status: 'published' },
    })
    expect(rejected.status).toBe(422)
    expect(errorCode(rejected)).toBe('PUBLISH_REJECTED')
    const stillApproved = await ctx.db.query<{ status: string; version: number }>(
      "SELECT status, version FROM story_chapters WHERE code = 'ch-flow'",
    )
    expect(stillApproved.rows[0]).toEqual({ status: 'approved', version: 1 })

    // 补齐可通过校验的节点后，再通过 status 发布：生成 version+1 快照与发布记录
    await upsertNode(author, 'ch-flow', { code: 'end', type: 'chapter_end', text: '结束', status: 'approved' })
    await upsertNode(author, 'ch-flow', {
      code: 'open',
      type: 'narration',
      text: '开场',
      entry: true,
      status: 'approved',
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'end' }],
    })
    const published = await author.request('POST', '/api/game/author/chapters/ch-flow/status', {
      key: idemKey('st'),
      body: { status: 'published' },
    })
    expect(published.status).toBe(200)
    expect(published.body).toMatchObject({ status: 'published', version: 2, playable: true })
    const records = await ctx.db.query<{ version: number; status: string }>(
      `SELECT r.version, v.status FROM publish_records r
       JOIN chapter_versions v ON v.chapter_id = (SELECT id FROM story_chapters WHERE code = 'ch-flow')
         AND v.version = r.version
       WHERE r.entity_id = 'ch-flow'`,
    )
    expect(records.rows).toEqual([{ version: 2, status: 'published' }])
    const audit = await ctx.db.query<{ action: string }>(
      "SELECT action FROM admin_audit_logs WHERE entity_type = 'chapter' AND entity_id = 'ch-flow' AND action = 'publish'",
    )
    expect(audit.rows).toHaveLength(1)

    const retired = await author.request('POST', '/api/game/author/chapters/ch-flow/status', {
      key: idemKey('st'),
      body: { status: 'retired' },
    })
    expect(retired.status).toBe(200)
    expect(retired.body.status).toBe('retired')

    const reopen = await author.request('POST', '/api/game/author/chapters/ch-flow/status', {
      key: idemKey('st'),
      body: { status: 'draft' },
    })
    expect(reopen.status).toBe(400)
    expect(errorCode(reopen)).toBe('INVALID_STATUS_TRANSITION')
  })

  it('已发布章节的编辑只写入 version+1 草稿，不改变线上版本；再次发布才原子提升草稿', async () => {
    const author = await createRoleClient(ctx, 'author')
    await createDraftChapter('ch-live-edit')
    await upsertNode(author, 'ch-live-edit', { code: 'end', type: 'chapter_end', text: '结束', status: 'approved' })
    await upsertNode(author, 'ch-live-edit', {
      code: 'open',
      type: 'narration',
      text: '开场（线上）',
      entry: true,
      status: 'approved',
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'end' }],
    })

    const firstPublish = await author.request('POST', '/api/game/author/chapters/ch-live-edit/publish', {
      key: idemKey('pub'),
      body: {},
    })
    expect(firstPublish.status).toBe(200)
    expect(firstPublish.body.version).toBe(2)

    const onlineBefore = async () =>
      (
        await ctx.db.query<{ text: string; status: string }>(
          `SELECT n.text, n.status FROM story_nodes n JOIN story_chapters c ON c.id = n.chapter_id
           WHERE c.code = 'ch-live-edit' AND n.version = 2 AND n.code = 'open'`,
        )
      ).rows[0]
    expect(await onlineBefore()).toEqual({ text: '开场（线上）', status: 'published' })

    // 发布后编辑：不显式传 status 也绝不能改动线上 version 2
    const edited = await upsertNode(author, 'ch-live-edit', {
      code: 'open',
      type: 'narration',
      text: '开场（草稿修改）',
      entry: true,
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'end' }],
    })
    expect(edited.status).toBe(200)
    expect(edited.body.status).toBe('draft')

    const chapterAfterEdit = await ctx.db.query<{ version: number; status: string }>(
      "SELECT version, status FROM story_chapters WHERE code = 'ch-live-edit'",
    )
    expect(chapterAfterEdit.rows[0]).toEqual({ version: 2, status: 'published' })
    expect(await onlineBefore()).toEqual({ text: '开场（线上）', status: 'published' })

    const draftRows = await ctx.db.query<{ version: number; code: string; text: string; status: string }>(
      `SELECT n.version, n.code, n.text, n.status FROM story_nodes n JOIN story_chapters c ON c.id = n.chapter_id
       WHERE c.code = 'ch-live-edit' AND n.version = 3 ORDER BY n.code`,
    )
    expect(draftRows.rows).toEqual([
      { version: 3, code: 'end', text: '结束', status: 'published' },
      { version: 3, code: 'open', text: '开场（草稿修改）', status: 'draft' },
    ])
    const draftVersion = await ctx.db.query<{ status: string }>(
      `SELECT v.status FROM chapter_versions v JOIN story_chapters c ON c.id = v.chapter_id
       WHERE c.code = 'ch-live-edit' AND v.version = 3`,
    )
    expect(draftVersion.rows[0].status).toBe('draft')

    // 草稿含 draft 节点时发布被拒绝，线上版本保持不变
    const rejected = await author.request('POST', '/api/game/author/chapters/ch-live-edit/publish', {
      key: idemKey('pub'),
      body: {},
    })
    expect(rejected.status).toBe(422)
    expect(errorCode(rejected)).toBe('PUBLISH_REJECTED')
    expect((await onlineBefore()).text).toBe('开场（线上）')

    // 把草稿节点改为 approved 后再次发布：提升为 version 3，version 2 线上内容保持不变
    await upsertNode(author, 'ch-live-edit', {
      code: 'open',
      type: 'narration',
      text: '开场（草稿修改）',
      entry: true,
      status: 'approved',
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'end' }],
    })
    const secondPublish = await author.request('POST', '/api/game/author/chapters/ch-live-edit/publish', {
      key: idemKey('pub'),
      body: {},
    })
    expect(secondPublish.status).toBe(200)
    expect(secondPublish.body).toMatchObject({ chapterId: 'ch-live-edit', version: 3, nodeCount: 2 })

    const onlineV2 = await ctx.db.query<{ text: string; status: string }>(
      `SELECT n.text, n.status FROM story_nodes n JOIN story_chapters c ON c.id = n.chapter_id
       WHERE c.code = 'ch-live-edit' AND n.version = 2 AND n.code = 'open'`,
    )
    expect(onlineV2.rows[0]).toEqual({ text: '开场（线上）', status: 'published' })
    const onlineV3 = await ctx.db.query<{ text: string; status: string }>(
      `SELECT n.text, n.status FROM story_nodes n JOIN story_chapters c ON c.id = n.chapter_id
       WHERE c.code = 'ch-live-edit' AND n.version = 3 AND n.code = 'open'`,
    )
    expect(onlineV3.rows[0]).toEqual({ text: '开场（草稿修改）', status: 'published' })
    const versions = await ctx.db.query<{ version: number; status: string; node_count: number }>(
      `SELECT v.version, v.status, v.node_count FROM chapter_versions v JOIN story_chapters c ON c.id = v.chapter_id
       WHERE c.code = 'ch-live-edit' ORDER BY v.version`,
    )
    expect(versions.rows).toEqual([
      { version: 1, status: 'draft', node_count: 0 },
      { version: 2, status: 'published', node_count: 2 },
      { version: 3, status: 'published', node_count: 2 },
    ])
    const records = await ctx.db.query<{ version: number }>(
      "SELECT version FROM publish_records WHERE entity_id = 'ch-live-edit' ORDER BY version",
    )
    expect(records.rows).toEqual([{ version: 2 }, { version: 3 }])

    // 再次编辑会从线上 version 3 复制出 version 4 草稿，而不是直接改 version 3
    await upsertNode(author, 'ch-live-edit', {
      code: 'open',
      type: 'narration',
      text: '开场（第三次修改）',
      entry: true,
      status: 'approved',
      choices: [{ code: 'go', kind: 'next', label: '继续', target: 'end' }],
    })
    const onlineAfterThird = await ctx.db.query<{ version: number; text: string }>(
      `SELECT n.version, n.text FROM story_nodes n JOIN story_chapters c ON c.id = n.chapter_id
       WHERE c.code = 'ch-live-edit' AND n.version = 3 AND n.code = 'open'`,
    )
    expect(onlineAfterThird.rows[0]).toEqual({ version: 3, text: '开场（草稿修改）' })
    const v4 = await ctx.db.query<{ text: string }>(
      `SELECT n.text FROM story_nodes n JOIN story_chapters c ON c.id = n.chapter_id
       WHERE c.code = 'ch-live-edit' AND n.version = 4 AND n.code = 'open'`,
    )
    expect(v4.rows[0].text).toBe('开场（第三次修改）')
    const chapterVersion = await ctx.db.query<{ version: number }>(
      "SELECT version FROM story_chapters WHERE code = 'ch-live-edit'",
    )
    expect(chapterVersion.rows[0].version).toBe(3)
  })
})

describe('引擎读取作者内容', () => {
  it('章节解锁条件不满足返回 CHAPTER_LOCKED；目标节点未过审返回 NODE_NOT_REACHABLE；节点视图带说话者名、入口、origin 与出口目标', async () => {
    const local = await createTestContext()
    try {
      await local.db.query(
        `INSERT INTO story_conditions (owner_type, owner_id, kind, subject, operator, value, sort_order)
         SELECT 'chapter', id, 'has_clue', 'clue-b', 'eq', 'true'::jsonb, 0
         FROM story_chapters WHERE code = 'ch1'`,
      )

      const player = createClient(local)
      await player.request('POST', '/api/game/session')
      const advanceBody = { chapterId: 'ch1', chapterVersion: 1, nodeId: 'start', action: { type: 'continue' } }

      const locked = await player.request('POST', '/api/game/me/advance', { key: idemKey('adv'), body: advanceBody })
      expect(locked.status).toBe(403)
      expect(errorCode(locked)).toBe('CHAPTER_LOCKED')

      const lockedNodes = await player.request('GET', '/api/game/chapters/ch1/nodes')
      expect(lockedNodes.status).toBe(403)
      expect(errorCode(lockedNodes)).toBe('CHAPTER_LOCKED')

      // 条件满足后，目标节点未过审仍不可推进
      await local.db.query("DELETE FROM story_conditions WHERE owner_type = 'chapter'")
      await local.db.query("UPDATE story_nodes SET status = 'draft' WHERE code = 'mid'")
      const blocked = await player.request('POST', '/api/game/me/advance', { key: idemKey('adv'), body: advanceBody })
      expect(blocked.status).toBe(409)
      expect(errorCode(blocked)).toBe('NODE_NOT_REACHABLE')

      // 节点列表同样只返回过审节点
      const visible = await player.request('GET', '/api/game/chapters/ch1/nodes')
      expect(visible.status).toBe(200)
      expect(visible.body.nodes.map((n: { id: string }) => n.id)).not.toContain('mid')

      await local.db.query("UPDATE story_nodes SET status = 'published' WHERE code = 'mid'")
      const ok = await player.request('POST', '/api/game/me/advance', { key: idemKey('adv'), body: advanceBody })
      expect(ok.status).toBe(200)
      expect(ok.body.node).toMatchObject({
        id: 'mid',
        type: 'dialogue',
        speaker: 'char-a',
        speakerName: '甲',
        sceneId: 'scene-x',
        entry: false,
        origin: 'canon',
      })
      expect(ok.body.node.choices.map((c: { id: string; target: string }) => [c.id, c.target])).toEqual([
        ['ask', 'ask'],
        ['leave', 'end'],
        ['take', 'clue'],
      ])
    } finally {
      await local.close()
    }
  }, 120_000)
})
