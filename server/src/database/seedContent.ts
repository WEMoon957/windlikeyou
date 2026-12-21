import type { Queryable } from './client'

/**
 * 种子内容：与前端硬编码（src/game/content/catalog.ts、src/data/characters.ts）逐条一致，
 * 由脚本或测试把同一份 TS 模块灌入数据库，避免两处各写一份造成漂移。
 * 幂等：按 code upsert，可重复执行；不会删除库中已有但本次未提供的条目。
 */
export const STORY_SLUG = 'fengguo-jishi'
export const STORY_TITLE = '枫国纪事'

type ContentStatus = 'draft' | 'pending_author' | 'approved' | 'published'

export interface SeedChapter {
  id: string
  number: string
  title: string
  sourceChapterId: string
  cover: string
  coverAlt: string
  status: ContentStatus
  version: number
  playable: boolean
  note: string
  summary: string
}

export interface SeedScene {
  id: string
  name: string
  image: string
  imageAlt: string
  description: string
  status: ContentStatus
  investigable: boolean
  note: string
}

export interface SeedCharacter {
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

export interface SeedClue {
  id: string
  title: string
  summary: string
  source: string
  sceneId: string | null
  relatedCharacterIds: string[]
  status: ContentStatus
}

export interface SeedEnding {
  id: string
  title: string
  kind: string
  description: string
  status: ContentStatus
}

export interface SeedPlaceholder {
  id: string
  title: string
  status: ContentStatus
}

export interface SeedContent {
  chapters: SeedChapter[]
  scenes: SeedScene[]
  characters: SeedCharacter[]
  clues: SeedClue[]
  endings: SeedEnding[]
  pendingPlaceholders: SeedPlaceholder[]
}

export interface SeedCounts {
  chapters: number
  scenes: number
  characters: number
  clues: number
  endings: number
  placeholders: number
}

export async function seedContent(tx: Queryable, content: SeedContent): Promise<SeedCounts> {
  const story = await tx.query<{ id: string }>(
    `INSERT INTO stories (slug, title, status)
     VALUES ($1, $2, 'published')
     ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title, status = 'published', updated_at = now()
     RETURNING id`,
    [STORY_SLUG, STORY_TITLE],
  )
  const storyId = story.rows[0].id

  const sceneIds = new Map<string, string>()
  let sort = 0
  for (const s of content.scenes) {
    const r = await tx.query<{ id: string }>(
      `INSERT INTO story_scenes (story_id, code, name, image, image_alt, description, status, investigable, note, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (code) DO UPDATE SET
         name = EXCLUDED.name, image = EXCLUDED.image, image_alt = EXCLUDED.image_alt,
         description = EXCLUDED.description, status = EXCLUDED.status,
         investigable = EXCLUDED.investigable, note = EXCLUDED.note, sort_order = EXCLUDED.sort_order,
         deleted_at = NULL, updated_at = now()
       RETURNING id`,
      [storyId, s.id, s.name, s.image, s.imageAlt, s.description, s.status, s.investigable, s.note, sort++],
    )
    sceneIds.set(s.id, r.rows[0].id)
  }

  const characterIds = new Map<string, string>()
  sort = 0
  for (const c of content.characters) {
    const r = await tx.query<{ id: string }>(
      `INSERT INTO story_characters
         (story_id, code, name, identity, faction, appear, image, short, quote, palette, keywords, bio, relations, status, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'published',$14)
       ON CONFLICT (code) DO UPDATE SET
         name = EXCLUDED.name, identity = EXCLUDED.identity, faction = EXCLUDED.faction,
         appear = EXCLUDED.appear, image = EXCLUDED.image, short = EXCLUDED.short, quote = EXCLUDED.quote,
         palette = EXCLUDED.palette, keywords = EXCLUDED.keywords, bio = EXCLUDED.bio,
         relations = EXCLUDED.relations, status = 'published', sort_order = EXCLUDED.sort_order,
         deleted_at = NULL, updated_at = now()
       RETURNING id`,
      [
        storyId,
        c.id,
        c.name,
        c.identity,
        c.faction,
        c.appear,
        c.image,
        c.short,
        c.quote ?? null,
        JSON.stringify(c.palette),
        JSON.stringify(c.keywords),
        JSON.stringify(c.bio),
        JSON.stringify(c.relations),
        sort++,
      ],
    )
    characterIds.set(c.id, r.rows[0].id)
  }

  sort = 0
  for (const c of content.chapters) {
    const r = await tx.query<{ id: string }>(
      `INSERT INTO story_chapters
         (story_id, code, number_label, title, source_chapter_id, cover, cover_alt, summary, status, version, playable, note, sort_order, published_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13, CASE WHEN $9 = 'published' THEN now() ELSE NULL END)
       ON CONFLICT (story_id, code) DO UPDATE SET
         number_label = EXCLUDED.number_label, title = EXCLUDED.title,
         source_chapter_id = EXCLUDED.source_chapter_id, cover = EXCLUDED.cover, cover_alt = EXCLUDED.cover_alt,
         summary = EXCLUDED.summary, status = EXCLUDED.status,
         version = GREATEST(story_chapters.version, EXCLUDED.version),
         playable = EXCLUDED.playable, note = EXCLUDED.note, sort_order = EXCLUDED.sort_order,
         deleted_at = NULL, updated_at = now()
       RETURNING id`,
      [
        storyId,
        c.id,
        c.number,
        c.title,
        c.sourceChapterId,
        c.cover,
        c.coverAlt,
        c.summary,
        c.status,
        c.version,
        c.playable,
        c.note,
        sort++,
      ],
    )
    const chapterId = r.rows[0].id
    // 每个已发布版本登记一行版本快照（节点外键依赖它）
    await tx.query(
      `INSERT INTO chapter_versions (chapter_id, version, status)
       SELECT $1, v, $2 FROM generate_series(1, $3) AS v
       ON CONFLICT (chapter_id, version) DO NOTHING`,
      [chapterId, c.status, c.version],
    )
  }

  sort = 0
  for (const c of content.clues) {
    const sceneId = c.sceneId ? (sceneIds.get(c.sceneId) ?? null) : null
    if (c.sceneId && !sceneId) throw new Error(`线索 ${c.id} 引用了不存在的场景 ${c.sceneId}`)
    const r = await tx.query<{ id: string }>(
      `INSERT INTO story_clues (story_id, code, title, summary, source, scene_id, status, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (code) DO UPDATE SET
         title = EXCLUDED.title, summary = EXCLUDED.summary, source = EXCLUDED.source,
         scene_id = EXCLUDED.scene_id, status = EXCLUDED.status, sort_order = EXCLUDED.sort_order,
         deleted_at = NULL, updated_at = now()
       RETURNING id`,
      [storyId, c.id, c.title, c.summary, c.source, sceneId, c.status, sort++],
    )
    const clueId = r.rows[0].id
    await tx.query('DELETE FROM story_clue_characters WHERE clue_id = $1', [clueId])
    for (const characterCode of c.relatedCharacterIds) {
      const characterId = characterIds.get(characterCode)
      if (!characterId) throw new Error(`线索 ${c.id} 引用了不存在的人物 ${characterCode}`)
      await tx.query(
        'INSERT INTO story_clue_characters (clue_id, character_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [clueId, characterId],
      )
    }
  }

  sort = 0
  for (const e of content.endings) {
    await tx.query(
      `INSERT INTO story_endings (story_id, code, title, kind, description, status, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (code) DO UPDATE SET
         title = EXCLUDED.title, kind = EXCLUDED.kind, description = EXCLUDED.description,
         status = EXCLUDED.status, sort_order = EXCLUDED.sort_order, deleted_at = NULL, updated_at = now()`,
      [storyId, e.id, e.title, e.kind, e.description, e.status, sort++],
    )
  }

  for (const p of content.pendingPlaceholders) {
    await tx.query(
      `INSERT INTO content_revisions (entity_type, entity_id, version, payload, status)
       VALUES ('placeholder', $1, 1, $2, $3)
       ON CONFLICT (entity_type, entity_id, version) DO UPDATE SET
         payload = EXCLUDED.payload, status = EXCLUDED.status`,
      [p.id, JSON.stringify({ title: p.title }), p.status],
    )
  }

  return {
    chapters: content.chapters.length,
    scenes: content.scenes.length,
    characters: content.characters.length,
    clues: content.clues.length,
    endings: content.endings.length,
    placeholders: content.pendingPlaceholders.length,
  }
}
