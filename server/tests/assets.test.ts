/**
 * 资产注册表：公开清单、作者后台（登记 / 替换 / 状态流转）、引用与缺失检测、审计日志。
 */
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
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

const baseAsset = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  assetType: 'background',
  name: '如意坊内景',
  description: '青灯与信笺',
  filePath: 'game-assets/backgrounds/bg.svg',
  width: 1280,
  height: 720,
  ...overrides,
})

const register = (client: TestClient, body: Record<string, unknown>, key = idemKey('reg')) =>
  client.request('POST', '/api/game/author/assets', { key, body })

describe('资产路径校验', () => {
  it('拒绝越界路径：..、绝对路径与反斜杠都被挡下', async () => {
    const author = await createRoleClient(ctx, 'author')
    for (const filePath of ['../secret.svg', '/etc/passwd', 'game-assets\\..\\secret.svg', './secret.svg']) {
      const res = await register(author, baseAsset({ assetId: 'bad-path', filePath }))
      expect(res.status).toBe(400)
      expect(errorCode(res)).toBe('VALIDATION_FAILED')
    }
  })
})

describe('资产公开清单', () => {
  it('只返回 approved / published 且未软删除的资产，关联字段用 code / slug', async () => {
    const author = await createRoleClient(ctx, 'author')
    const created = await register(
      author,
      baseAsset({
        assetId: 'bg-public',
        status: 'approved',
        characterId: 'char-a',
        sceneId: 'scene-x',
        storyId: 'fengguo-jishi',
        chapterId: 'ch1',
      }),
    )
    expect(created.status).toBe(201)
    expect(created.body).toEqual({
      assetId: 'bg-public',
      assetType: 'background',
      name: '如意坊内景',
      description: '青灯与信笺',
      filePath: 'game-assets/backgrounds/bg.svg',
      width: 1280,
      height: 720,
      version: 1,
      status: 'approved',
      characterId: 'char-a',
      sceneId: 'scene-x',
      storyId: 'fengguo-jishi',
      chapterId: 'ch1',
    })

    await register(author, baseAsset({ assetId: 'bg-draft', status: 'draft' }))

    const res = await createClient(ctx).request('GET', '/api/game/assets', { anonymous: true })
    expect(res.status).toBe(200)
    expect(res.body.map((x: { assetId: string }) => x.assetId)).toEqual(['bg-public'])

    await ctx.db.query("UPDATE game_assets SET deleted_at = now() WHERE asset_id = 'bg-public'")
    const after = await createClient(ctx).request('GET', '/api/game/assets', { anonymous: true })
    expect(after.body).toEqual([])
  })
})

describe('作者资产后台', () => {
  it('未登录 401、玩家角色 403、作者与管理员可访问', async () => {
    const anonymous = await createClient(ctx).request('GET', '/api/game/author/assets/unused', { anonymous: true })
    expect(anonymous.status).toBe(401)
    expect(errorCode(anonymous)).toBe('AUTH_REQUIRED')

    const player = createClient(ctx)
    await player.request('POST', '/api/game/session')
    const forbidden = await player.request('GET', '/api/game/author/assets/unused')
    expect(forbidden.status).toBe(403)
    expect(errorCode(forbidden)).toBe('FORBIDDEN')

    const admin = await createRoleClient(ctx, 'admin')
    const ok = await admin.request('GET', '/api/game/author/assets/unused')
    expect(ok.status).toBe(200)
  })

  it('登记：缺少幂等键被拒；重复 assetId 返回 409；同一幂等键重放不重复写入', async () => {
    const author = await createRoleClient(ctx, 'author')
    const body = baseAsset({ assetId: 'bg-dup', name: '', description: '' })

    const noKey = await author.request('POST', '/api/game/author/assets', { body })
    expect(noKey.status).toBe(400)
    expect(errorCode(noKey)).toBe('IDEMPOTENCY_KEY_REQUIRED')

    const key = idemKey('dup')
    const first = await register(author, body, key)
    expect(first.status).toBe(201)
    const replay = await register(author, body, key)
    expect(replay.status).toBe(201)
    expect(replay.headers.get('x-idempotent-replay')).toBe('true')
    expect(replay.body).toEqual(first.body)

    const conflict = await register(author, { ...body, filePath: 'game-assets/backgrounds/other.svg' })
    expect(conflict.status).toBe(409)
    expect(errorCode(conflict)).toBe('ASSET_ALREADY_EXISTS')

    const versions = await ctx.db.query<{ count: string }>(
      'SELECT count(*)::text AS count FROM game_asset_versions v JOIN game_assets a ON a.id = v.asset_id WHERE a.asset_id = $1',
      ['bg-dup'],
    )
    expect(versions.rows[0].count).toBe('1')
  })

  it('替换图片：版本 +1、状态回到 review，并写入版本历史', async () => {
    const author = await createRoleClient(ctx, 'author')
    await register(author, baseAsset({ assetId: 'bg-replace', status: 'approved' }))

    const replaced = await author.request('PUT', '/api/game/author/assets/bg-replace', {
      key: idemKey('put'),
      body: { filePath: 'game-assets/backgrounds/bg-replace-v2.svg', width: 1920, height: 1080, note: '重绘' },
    })
    expect(replaced.status).toBe(200)
    expect(replaced.body).toMatchObject({
      assetId: 'bg-replace',
      filePath: 'game-assets/backgrounds/bg-replace-v2.svg',
      width: 1920,
      height: 1080,
      version: 2,
      status: 'review',
    })

    const versions = await ctx.db.query<{ version: number; note: string | null }>(
      'SELECT v.version, v.note FROM game_asset_versions v JOIN game_assets a ON a.id = v.asset_id WHERE a.asset_id = $1 ORDER BY v.version',
      ['bg-replace'],
    )
    expect(versions.rows).toEqual([
      { version: 1, note: '登记' },
      { version: 2, note: '重绘' },
    ])
  })

  it('状态流转：draft → review → approved → published → archived，非法流转 400', async () => {
    const author = await createRoleClient(ctx, 'author')
    await register(author, baseAsset({ assetId: 'bg-flow' }))

    const skipped = await author.request('POST', '/api/game/author/assets/bg-flow/status', {
      key: idemKey('st'),
      body: { status: 'published' },
    })
    expect(skipped.status).toBe(400)
    expect(errorCode(skipped)).toBe('INVALID_STATUS_TRANSITION')

    for (const status of ['review', 'approved', 'published', 'archived']) {
      const res = await author.request('POST', '/api/game/author/assets/bg-flow/status', {
        key: idemKey('st'),
        body: { status },
      })
      expect(res.status).toBe(200)
      expect(res.body.status).toBe(status)
    }

    const reopen = await author.request('POST', '/api/game/author/assets/bg-flow/status', {
      key: idemKey('st'),
      body: { status: 'draft' },
    })
    expect(reopen.status).toBe(400)
    expect(errorCode(reopen)).toBe('INVALID_STATUS_TRANSITION')
  })

  it('引用检查、未使用与缺失检测（未配置 ASSETS_DIR 时跳过文件检查）', async () => {
    const author = await createRoleClient(ctx, 'author')
    await register(author, baseAsset({ assetId: 'cover-ch1', assetType: 'chapter_cover', status: 'approved' }))
    await register(author, baseAsset({ assetId: 'bg-node', status: 'approved' }))
    await register(author, baseAsset({ assetId: 'bg-unused', status: 'approved' }))

    await ctx.db.query("UPDATE story_chapters SET cover_asset_id = 'cover-ch1' WHERE code = 'ch1'")
    await ctx.db.query('UPDATE story_nodes SET visual = $1 WHERE code = $2', [
      JSON.stringify({
        background: 'bg-node',
        characters: [{ characterId: 'char-a', assetId: 'char-a-calm', position: 'left' }],
      }),
      'start',
    ])
    await ctx.db.query("UPDATE story_endings SET illustration_asset_id = 'ghost-ending' WHERE code = 'end-a'")

    const references = await author.request('GET', '/api/game/author/assets/bg-node/references')
    expect(references.status).toBe(200)
    expect(references.body).toEqual({
      assetId: 'bg-node',
      registered: true,
      references: [
        {
          kind: 'node_visual',
          entityId: 'ch1:start',
          field: 'visual.background',
          chapterCode: 'ch1',
          nodeCode: 'start',
          version: 1,
        },
      ],
    })

    const unused = await author.request('GET', '/api/game/author/assets/unused')
    const unusedIds = unused.body.assets.map((x: { assetId: string }) => x.assetId)
    expect(unusedIds).toContain('bg-unused')
    expect(unusedIds).not.toContain('bg-node')
    expect(unusedIds).not.toContain('cover-ch1')

    const missing = await author.request('GET', '/api/game/author/assets/missing')
    expect(missing.body.fileChecked).toBe(false)
    const missingIds = missing.body.items.map((x: { assetId: string }) => x.assetId)
    expect(missingIds).toContain('ghost-ending')
    expect(missingIds).toContain('char-a-calm')
    expect(missingIds).not.toContain('bg-node')
    const ghost = missing.body.items.find((x: { assetId: string }) => x.assetId === 'ghost-ending')
    expect(ghost).toMatchObject({ reason: 'unregistered', status: null, fileChecked: false, fileExists: null })
    expect(ghost.references[0]).toMatchObject({ kind: 'ending_illustration', entityId: 'end-a' })
  })

  it('配置 ASSETS_DIR 后检查文件是否存在', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'qf-assets-'))
    await writeFile(path.join(dir, 'ok.svg'), '<svg/>')
    const local = await createTestContext({ ASSETS_DIR: dir })
    try {
      const author = await createRoleClient(local, 'author')
      await register(author, baseAsset({ assetId: 'file-ok', filePath: 'ok.svg', status: 'approved' }))
      await register(author, baseAsset({ assetId: 'file-gone', filePath: 'gone.svg', status: 'approved' }))
      await local.db.query("UPDATE story_chapters SET cover_asset_id = 'file-ok' WHERE code = 'ch1'")
      await local.db.query("UPDATE story_endings SET illustration_asset_id = 'file-gone' WHERE code = 'end-a'")

      const missing = await author.request('GET', '/api/game/author/assets/missing')
      expect(missing.body.fileChecked).toBe(true)
      expect(missing.body.items.map((x: { assetId: string }) => x.assetId)).toEqual(['file-gone'])
      expect(missing.body.items[0]).toMatchObject({
        assetId: 'file-gone',
        reason: 'file_missing',
        status: 'approved',
        fileChecked: true,
        fileExists: false,
      })
    } finally {
      await local.close()
      await rm(dir, { recursive: true, force: true })
    }
  }, 120_000)

  it('所有写操作写入审计日志', async () => {
    const author = await createRoleClient(ctx, 'author')
    await register(author, baseAsset({ assetId: 'bg-audit' }))
    await author.request('PUT', '/api/game/author/assets/bg-audit', {
      key: idemKey('put'),
      body: { filePath: 'game-assets/backgrounds/bg-audit-v2.svg', width: 800, height: 600 },
    })
    await author.request('POST', '/api/game/author/assets/bg-audit/status', {
      key: idemKey('st'),
      body: { status: 'approved' },
    })

    const { rows } = await ctx.db.query<{ action: string; actor: string }>(
      `SELECT action, actor_user_id AS actor FROM admin_audit_logs
       WHERE entity_type = 'asset' AND entity_id = 'bg-audit' ORDER BY created_at, id`,
    )
    expect(rows.map((r) => r.action)).toEqual(['create', 'update', 'review'])
    expect(rows.every((r) => r.actor === author.userId)).toBe(true)
  })
})
