import { existsSync } from 'node:fs'
import path from 'node:path'
import type { Queryable } from '../../database/client'
import { AppError } from '../../errors'

export type AssetType =
  | 'background'
  | 'character'
  | 'illustration'
  | 'item'
  | 'clue'
  | 'chapter_cover'
  | 'ending'
  | 'ui'

export type AssetStatus = 'draft' | 'review' | 'approved' | 'published' | 'archived'

/** 与前端 src/game/assets/types.ts 的 GameAsset 字段一一对应 */
export interface GameAssetDto {
  assetId: string
  assetType: AssetType
  name: string
  description: string
  filePath: string
  width: number
  height: number
  version: number
  status: AssetStatus
  characterId?: string
  sceneId?: string
  storyId?: string
  chapterId?: string
}

interface AssetRow {
  asset_id: string
  asset_type: AssetType
  name: string | null
  description: string | null
  file_path: string | null
  width: number | null
  height: number | null
  version: number
  status: AssetStatus
  character_code: string | null
  scene_code: string | null
  story_slug: string | null
  chapter_code: string | null
}

const ASSET_SELECT = `
  SELECT a.asset_id, a.asset_type, a.name, a.description, a.file_path, a.width, a.height, a.version, a.status,
         ch.code AS character_code, sc.code AS scene_code, s.slug AS story_slug, c.code AS chapter_code
  FROM game_assets a
  LEFT JOIN story_characters ch ON ch.id = a.character_id
  LEFT JOIN story_scenes sc ON sc.id = a.scene_id
  LEFT JOIN stories s ON s.id = a.story_id
  LEFT JOIN story_chapters c ON c.id = a.chapter_id`

const toDto = (r: AssetRow): GameAssetDto => ({
  assetId: r.asset_id,
  assetType: r.asset_type,
  name: r.name ?? '',
  description: r.description ?? '',
  filePath: r.file_path ?? '',
  width: r.width ?? 0,
  height: r.height ?? 0,
  version: r.version,
  status: r.status,
  ...(r.character_code ? { characterId: r.character_code } : {}),
  ...(r.scene_code ? { sceneId: r.scene_code } : {}),
  ...(r.story_slug ? { storyId: r.story_slug } : {}),
  ...(r.chapter_code ? { chapterId: r.chapter_code } : {}),
})

/** 公开清单：只有 approved / published 且未软删除的资产 */
export async function listPublicAssets(db: Queryable): Promise<GameAssetDto[]> {
  const { rows } = await db.query<AssetRow>(
    `${ASSET_SELECT}
     WHERE a.deleted_at IS NULL AND a.status IN ('approved', 'published')
     ORDER BY a.asset_id`,
  )
  return rows.map(toDto)
}

export async function listRegisteredAssets(db: Queryable): Promise<GameAssetDto[]> {
  const { rows } = await db.query<AssetRow>(`${ASSET_SELECT} WHERE a.deleted_at IS NULL ORDER BY a.asset_id`)
  return rows.map(toDto)
}

export async function getAssetByCode(db: Queryable, assetId: string): Promise<GameAssetDto | null> {
  const { rows } = await db.query<AssetRow>(`${ASSET_SELECT} WHERE a.asset_id = $1 AND a.deleted_at IS NULL`, [
    assetId,
  ])
  return rows[0] ? toDto(rows[0]) : null
}

export interface RegisterAssetInput {
  assetId: string
  assetType: AssetType
  name: string
  description: string
  filePath: string
  width: number
  height: number
  status?: AssetStatus
  characterId?: string
  sceneId?: string
  storyId?: string
  chapterId?: string
}

async function resolveOptionalIds(
  tx: Queryable,
  input: Pick<RegisterAssetInput, 'characterId' | 'sceneId' | 'storyId' | 'chapterId'>,
): Promise<{ characterId: string | null; sceneId: string | null; storyId: string | null; chapterId: string | null }> {
  const one = async (sql: string, code: string | undefined): Promise<string | null> => {
    if (!code) return null
    const { rows } = await tx.query<{ id: string }>(sql, [code])
    if (!rows[0]) throw new AppError('VALIDATION_FAILED', `引用了不存在的内容：${code}`)
    return rows[0].id
  }
  return {
    characterId: await one('SELECT id FROM story_characters WHERE code = $1', input.characterId),
    sceneId: await one('SELECT id FROM story_scenes WHERE code = $1', input.sceneId),
    storyId: await one('SELECT id FROM stories WHERE slug = $1', input.storyId),
    chapterId: await one('SELECT id FROM story_chapters WHERE code = $1', input.chapterId),
  }
}

/** 登记资产：asset_id 唯一，重复登记返回 ASSET_ALREADY_EXISTS；登记同时写入 v1 历史行 */
export async function registerAsset(
  tx: Queryable,
  input: RegisterAssetInput,
  actorUserId: string,
): Promise<GameAssetDto> {
  const refs = await resolveOptionalIds(tx, input)
  let assetUuid: string
  try {
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO game_assets
         (asset_id, asset_type, name, description, file_path, width, height, status,
          character_id, scene_id, story_id, chapter_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING id`,
      [
        input.assetId,
        input.assetType,
        input.name,
        input.description,
        input.filePath,
        input.width,
        input.height,
        input.status ?? 'draft',
        refs.characterId,
        refs.sceneId,
        refs.storyId,
        refs.chapterId,
      ],
    )
    assetUuid = inserted.rows[0].id
  } catch (err) {
    if ((err as { code?: string }).code === '23505') {
      throw new AppError('ASSET_ALREADY_EXISTS', `资产 ${input.assetId} 已登记`, { assetId: input.assetId })
    }
    throw err
  }

  await tx.query(
    `INSERT INTO game_asset_versions (asset_id, version, file_path, width, height, status, note, created_by)
     VALUES ($1, 1, $2, $3, $4, $5, '登记', $6)`,
    [assetUuid, input.filePath, input.width, input.height, input.status ?? 'draft', actorUserId],
  )

  const asset = await getAssetByCode(tx, input.assetId)
  if (!asset) throw new Error('内容配置错误：刚登记的资产不可读')
  return asset
}

export interface ReplaceAssetInput {
  filePath: string
  width: number
  height: number
  note?: string
}

/** 替换图片：版本 +1、写历史行，状态回到 review */
export async function replaceAssetImage(
  tx: Queryable,
  assetId: string,
  input: ReplaceAssetInput,
  actorUserId: string,
): Promise<GameAssetDto> {
  const { rows } = await tx.query<{ id: string; version: number }>(
    'SELECT id, version FROM game_assets WHERE asset_id = $1 AND deleted_at IS NULL FOR UPDATE',
    [assetId],
  )
  const row = rows[0]
  if (!row) throw new AppError('NOT_FOUND', `资产 ${assetId} 不存在`)

  const nextVersion = row.version + 1
  await tx.query(
    `UPDATE game_assets
     SET file_path = $2, width = $3, height = $4, version = $5, status = 'review', updated_at = now()
     WHERE id = $1`,
    [row.id, input.filePath, input.width, input.height, nextVersion],
  )
  await tx.query(
    `INSERT INTO game_asset_versions (asset_id, version, file_path, width, height, status, note, created_by)
     VALUES ($1, $2, $3, $4, $5, 'review', $6, $7)`,
    [row.id, nextVersion, input.filePath, input.width, input.height, input.note ?? null, actorUserId],
  )

  const asset = await getAssetByCode(tx, assetId)
  if (!asset) throw new Error('内容配置错误：刚替换的资产不可读')
  return asset
}

const STATUS_FLOW: Record<AssetStatus, AssetStatus | null> = {
  draft: 'review',
  review: 'approved',
  approved: 'published',
  published: 'archived',
  archived: null,
}

/** 状态流转：draft → review → approved → published → archived，其余一律拒绝 */
export async function changeAssetStatus(tx: Queryable, assetId: string, next: AssetStatus): Promise<GameAssetDto> {
  const { rows } = await tx.query<{ id: string; status: AssetStatus }>(
    'SELECT id, status FROM game_assets WHERE asset_id = $1 AND deleted_at IS NULL FOR UPDATE',
    [assetId],
  )
  const row = rows[0]
  if (!row) throw new AppError('NOT_FOUND', `资产 ${assetId} 不存在`)
  if (STATUS_FLOW[row.status] !== next) {
    throw new AppError('INVALID_STATUS_TRANSITION', `资产状态不能从 ${row.status} 变为 ${next}`, {
      from: row.status,
      to: next,
    })
  }
  await tx.query("UPDATE game_assets SET status = $2, updated_at = now() WHERE id = $1", [row.id, next])

  const asset = await getAssetByCode(tx, assetId)
  if (!asset) throw new Error('内容配置错误：刚更新的资产不可读')
  return asset
}

export interface AssetReference {
  kind: 'chapter_cover' | 'scene_background' | 'clue_image' | 'ending_illustration' | 'character_portrait' | 'node_visual'
  entityId: string
  field: string
  chapterCode?: string
  nodeCode?: string
  version?: number
}

interface NodeVisualRow {
  chapter_code: string
  node_code: string
  version: number
  visual: { background?: string; illustration?: string; characters?: { assetId?: string }[] } | null
}

/**
 * 收集内容对 assetId 的全部引用；assetId 省略时返回全部引用（缺失 / 未使用检测用）。
 */
export async function collectAssetReferences(db: Queryable, assetId?: string): Promise<Map<string, AssetReference[]>> {
  const map = new Map<string, AssetReference[]>()
  const push = (id: string | null | undefined, ref: AssetReference) => {
    if (!id) return
    const list = map.get(id) ?? []
    list.push(ref)
    map.set(id, list)
  }

  const params = assetId ? [assetId] : []

  const simple = async (
    table: string,
    column: string,
    kind: AssetReference['kind'],
    field: string,
  ): Promise<void> => {
    const { rows } = await db.query<{ code: string; asset_id: string }>(
      `SELECT code, ${column} AS asset_id FROM ${table}
       WHERE deleted_at IS NULL AND ${column} IS NOT NULL ${assetId ? `AND ${column} = $1` : ''}
       ORDER BY code`,
      params,
    )
    for (const row of rows) push(row.asset_id, { kind, entityId: row.code, field })
  }

  await simple('story_chapters', 'cover_asset_id', 'chapter_cover', 'coverAssetId')
  await simple('story_scenes', 'background_asset_id', 'scene_background', 'backgroundAssetId')
  await simple('story_clues', 'image_asset_id', 'clue_image', 'imageAssetId')
  await simple('story_endings', 'illustration_asset_id', 'ending_illustration', 'illustrationAssetId')
  await simple('story_characters', 'portrait_asset_id', 'character_portrait', 'portraitAssetId')

  const nodeRows = await db.query<NodeVisualRow>(
    `SELECT c.code AS chapter_code, n.code AS node_code, n.version, n.visual
     FROM story_nodes n
     JOIN story_chapters c ON c.id = n.chapter_id
     WHERE n.visual IS NOT NULL AND n.visual <> '{}'::jsonb
       ${
         assetId
           ? `AND (n.visual->>'background' = $1 OR n.visual->>'illustration' = $1
                 OR EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(n.visual->'characters', '[]'::jsonb)) el
                            WHERE el->>'assetId' = $1))`
           : ''
       }
     ORDER BY c.code, n.version, n.code`,
    params,
  )
  for (const row of nodeRows.rows) {
    const visual = row.visual ?? {}
    const base = { kind: 'node_visual' as const, entityId: `${row.chapter_code}:${row.node_code}`, chapterCode: row.chapter_code, nodeCode: row.node_code, version: row.version }
    if (visual.background) push(visual.background, { ...base, field: 'visual.background' })
    if (visual.illustration) push(visual.illustration, { ...base, field: 'visual.illustration' })
    for (const [index, character] of (visual.characters ?? []).entries()) {
      if (character?.assetId) push(character.assetId, { ...base, field: `visual.characters[${index}].assetId` })
    }
  }

  return map
}

export async function findAssetReferences(db: Queryable, assetId: string): Promise<AssetReference[]> {
  const map = await collectAssetReferences(db, assetId)
  return map.get(assetId) ?? []
}

/** 已登记但没有任何内容引用的资产 */
export async function findUnusedAssets(db: Queryable): Promise<GameAssetDto[]> {
  const references = await collectAssetReferences(db)
  const assets = await listRegisteredAssets(db)
  return assets.filter((asset) => !references.has(asset.assetId))
}

export interface MissingAssetItem {
  assetId: string
  reason: 'unregistered' | 'not_approved' | 'file_missing'
  status: string | null
  references: AssetReference[]
  fileChecked: boolean
  fileExists: boolean | null
}

export interface MissingAssetsReport {
  fileChecked: boolean
  items: MissingAssetItem[]
}

/** 资产文件必须落在资产目录内：解析后的绝对路径仍需以目录开头 */
export function existsWithinDir(dir: string, filePath: string): boolean {
  const base = path.resolve(dir)
  const target = path.resolve(base, filePath)
  if (target !== base && !target.startsWith(base + path.sep)) return false
  return existsSync(target)
}

/** 被内容引用但未登记 / 未过审（可选：文件不存在）的 assetId */
export async function findMissingAssets(db: Queryable, assetsDir?: string): Promise<MissingAssetsReport> {
  const references = await collectAssetReferences(db)
  const assetIds = [...references.keys()].sort()
  const fileChecked = !!assetsDir

  const registered = new Map<string, { status: string; file_path: string | null }>()
  if (assetIds.length > 0) {
    const { rows } = await db.query<{ asset_id: string; status: string; file_path: string | null }>(
      'SELECT asset_id, status, file_path FROM game_assets WHERE deleted_at IS NULL AND asset_id = ANY($1::text[])',
      [assetIds],
    )
    for (const row of rows) registered.set(row.asset_id, { status: row.status, file_path: row.file_path })
  }

  const items: MissingAssetItem[] = []
  for (const assetId of assetIds) {
    const row = registered.get(assetId)
    const fileExists =
      fileChecked && row?.file_path
        ? existsWithinDir(assetsDir as string, row.file_path)
        : null
    let reason: MissingAssetItem['reason'] | null = null
    if (!row) reason = 'unregistered'
    else if (row.status !== 'approved' && row.status !== 'published') reason = 'not_approved'
    else if (fileExists === false) reason = 'file_missing'
    if (!reason) continue
    items.push({
      assetId,
      reason,
      status: row?.status ?? null,
      references: references.get(assetId) ?? [],
      fileChecked,
      fileExists,
    })
  }

  return { fileChecked, items }
}
