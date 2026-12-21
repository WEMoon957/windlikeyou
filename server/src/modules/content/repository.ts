import type { Queryable } from '../../database/client'
import { STORY_SLUG } from '../../database/seedContent'
import { sha256 } from '../../utils/crypto'

/** 与前端 src/game/api/contract.ts 的 DTO 一一对应（id 即 code） */
export interface ChapterSummary {
  id: string
  number: string
  title: string
  sourceChapterId: string
  cover: string
  coverAlt: string
  status: string
  version: number
  playable: boolean
  note: string
  summary: string
}

export interface SceneSummary {
  id: string
  name: string
  image: string
  imageAlt: string
  description: string
  status: string
  investigable: boolean
  note: string
}

export interface CharacterEntry {
  id: string
  name: string
  identity: string
  faction: string
  appear: string
  image: string
  short: string
  quote?: string
  palette: { name: string; hex: string }[]
  keywords: string[]
  relations: { name: string; id?: string; note: string }[]
  bio: string[]
}

export interface ClueSummary {
  id: string
  title: string
  summary: string
  source: string
  sceneId: string | null
  relatedCharacterIds: string[]
  status: string
}

export interface EndingSummary {
  id: string
  title: string
  kind: string
  description: string
  status: string
}

export interface PendingPlaceholder {
  id: string
  title: string
  status: string
}

/** 只返回已发布、未软删除的内容；未审核内容在任何读取接口都不可见 */
export async function listChapters(db: Queryable): Promise<ChapterSummary[]> {
  const { rows } = await db.query<{
    code: string
    number_label: string
    title: string
    source_chapter_id: string | null
    cover: string
    cover_alt: string
    status: string
    version: number
    playable: boolean
    note: string
    summary: string
  }>(
    `SELECT c.code, c.number_label, c.title, c.source_chapter_id, c.cover, c.cover_alt,
            c.status, c.version, c.playable, c.note, c.summary
     FROM story_chapters c
     JOIN stories s ON s.id = c.story_id AND s.slug = $1
     WHERE c.status = 'published' AND c.deleted_at IS NULL
     ORDER BY c.sort_order, c.code`,
    [STORY_SLUG],
  )
  return rows.map((r) => ({
    id: r.code,
    number: r.number_label,
    title: r.title,
    sourceChapterId: r.source_chapter_id ?? '',
    cover: r.cover,
    coverAlt: r.cover_alt,
    status: r.status,
    version: r.version,
    playable: r.playable,
    note: r.note,
    summary: r.summary,
  }))
}

export async function listScenes(db: Queryable): Promise<SceneSummary[]> {
  const { rows } = await db.query<{
    code: string
    name: string
    image: string
    image_alt: string
    description: string
    status: string
    investigable: boolean
    note: string
  }>(
    `SELECT sc.code, sc.name, sc.image, sc.image_alt, sc.description, sc.status, sc.investigable, sc.note
     FROM story_scenes sc
     JOIN stories s ON s.id = sc.story_id AND s.slug = $1
     WHERE sc.status = 'published' AND sc.deleted_at IS NULL
     ORDER BY sc.sort_order, sc.code`,
    [STORY_SLUG],
  )
  return rows.map((r) => ({
    id: r.code,
    name: r.name,
    image: r.image,
    imageAlt: r.image_alt,
    description: r.description,
    status: r.status,
    investigable: r.investigable,
    note: r.note,
  }))
}

export async function listCharacters(db: Queryable): Promise<CharacterEntry[]> {
  const { rows } = await db.query<{
    code: string
    name: string
    identity: string
    faction: string
    appear: string
    image: string
    short: string
    quote: string | null
    palette: CharacterEntry['palette']
    keywords: string[]
    bio: string[]
    relations: CharacterEntry['relations']
  }>(
    `SELECT ch.code, ch.name, ch.identity, ch.faction, ch.appear, ch.image, ch.short, ch.quote,
            ch.palette, ch.keywords, ch.bio, ch.relations
     FROM story_characters ch
     JOIN stories s ON s.id = ch.story_id AND s.slug = $1
     WHERE ch.status = 'published' AND ch.deleted_at IS NULL
     ORDER BY ch.sort_order, ch.code`,
    [STORY_SLUG],
  )
  return rows.map((r) => ({
    id: r.code,
    name: r.name,
    identity: r.identity,
    faction: r.faction,
    appear: r.appear,
    image: r.image,
    short: r.short,
    ...(r.quote ? { quote: r.quote } : {}),
    palette: r.palette,
    keywords: r.keywords,
    relations: r.relations,
    bio: r.bio,
  }))
}

export async function listClues(db: Queryable): Promise<ClueSummary[]> {
  const { rows } = await db.query<{
    code: string
    title: string
    summary: string
    source: string
    status: string
    scene_code: string | null
    character_codes: string[] | null
  }>(
    `SELECT c.code, c.title, c.summary, c.source, c.status,
            sc.code AS scene_code,
            (SELECT array_agg(ch.code ORDER BY ch.code)
             FROM story_clue_characters cc
             JOIN story_characters ch ON ch.id = cc.character_id
             WHERE cc.clue_id = c.id) AS character_codes
     FROM story_clues c
     JOIN stories s ON s.id = c.story_id AND s.slug = $1
     LEFT JOIN story_scenes sc ON sc.id = c.scene_id AND sc.deleted_at IS NULL
     WHERE c.status = 'published' AND c.deleted_at IS NULL
     ORDER BY c.sort_order, c.code`,
    [STORY_SLUG],
  )
  return rows.map((r) => ({
    id: r.code,
    title: r.title,
    summary: r.summary,
    source: r.source,
    sceneId: r.scene_code,
    relatedCharacterIds: r.character_codes ?? [],
    status: r.status,
  }))
}

export async function listEndings(db: Queryable): Promise<EndingSummary[]> {
  const { rows } = await db.query<{ code: string; title: string; kind: string; description: string; status: string }>(
    `SELECT e.code, e.title, e.kind, e.description, e.status
     FROM story_endings e
     JOIN stories s ON s.id = e.story_id AND s.slug = $1
     WHERE e.status = 'published' AND e.deleted_at IS NULL
     ORDER BY e.sort_order, e.code`,
    [STORY_SLUG],
  )
  return rows.map((r) => ({
    id: r.code,
    title: r.title,
    kind: r.kind,
    description: r.description,
    status: r.status,
  }))
}

/** 待作者确认的占位：只暴露标题，不暴露内容 */
export async function listPendingPlaceholders(db: Queryable): Promise<PendingPlaceholder[]> {
  const { rows } = await db.query<{ entity_id: string; title: string; status: string }>(
    `SELECT entity_id, payload->>'title' AS title, status
     FROM content_revisions
     WHERE entity_type = 'placeholder' AND status = 'pending_author'
     ORDER BY entity_id`,
  )
  return rows.map((r) => ({ id: r.entity_id, title: r.title, status: r.status }))
}

/** 内容版本指纹：客户端据此失效本地缓存 */
export async function contentVersion(db: Queryable): Promise<string> {
  const { rows } = await db.query<{ parts: string[] }>(
    `SELECT ARRAY[
       (SELECT count(*)::text || ':' || coalesce(max(updated_at)::text, '') FROM story_chapters WHERE deleted_at IS NULL),
       (SELECT count(*)::text || ':' || coalesce(max(updated_at)::text, '') FROM story_scenes WHERE deleted_at IS NULL),
       (SELECT count(*)::text || ':' || coalesce(max(updated_at)::text, '') FROM story_characters WHERE deleted_at IS NULL),
       (SELECT count(*)::text || ':' || coalesce(max(updated_at)::text, '') FROM story_clues WHERE deleted_at IS NULL),
       (SELECT count(*)::text || ':' || coalesce(max(updated_at)::text, '') FROM story_endings WHERE deleted_at IS NULL),
       (SELECT count(*)::text || ':' || coalesce(max(updated_at)::text, '') FROM story_nodes),
       (SELECT count(*)::text FROM content_revisions WHERE entity_type = 'placeholder' AND status = 'pending_author')
     ] AS parts`,
  )
  return sha256(rows[0].parts.join('|')).slice(0, 32)
}
