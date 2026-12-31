import type { Queryable } from './client'

/**
 * 种子内容：与前端硬编码（src/game/content/catalog.ts、src/data/characters.ts、
 * src/game/content/story、src/game/assets/manifest.json）逐条一致，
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
  /** 章节封面资产（assetId） */
  coverAssetId?: string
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
  /** 线索配图资产（assetId） */
  imageAssetId?: string
}

export interface SeedEnding {
  id: string
  title: string
  kind: string
  description: string
  status: ContentStatus
  /** 结局插画资产（assetId） */
  illustrationAssetId?: string
}

export interface SeedPlaceholder {
  id: string
  title: string
  status: ContentStatus
}

/** 技能内容：等级曲线 + 解锁条件 + 与角色数值联动的系数 */
export interface SeedSkillLevel {
  level: number
  damage: number
  heal: number
  cooldown: number
  cost: number
}

export interface SeedSkill {
  id: string
  name: string
  description: string
  characterId: string | null
  kind: string
  resourceCode: string
  unlockHint: string
  unlock: SeedStoryCondition[]
  levels: SeedSkillLevel[]
  powerVariable: string
  damagePowerWeight: number
  healPowerWeight: number
  status: ContentStatus
}

export interface SeedStoryCondition {
  kind: string
  subject: string
  operator: string
  value: unknown
}

export interface SeedStoryEffect {
  kind: string
  subject: string
  value?: unknown
}

export interface SeedStoryChoice {
  code: string
  kind: string
  label: string
  target: string
  origin?: string
  conditions?: SeedStoryCondition[]
  effects?: SeedStoryEffect[]
}

export interface SeedStoryNode {
  code: string
  type: string
  text: string
  origin: string
  speaker?: string
  sceneId?: string
  entry?: boolean
  /** 节点视觉表现：只含 assetId */
  visual?: unknown
  conditions?: SeedStoryCondition[]
  effects?: SeedStoryEffect[]
  choices: SeedStoryChoice[]
}

export interface SeedStoryEnding {
  code: string
  title: string
  kind: string
  description: string
  illustrationAssetId?: string
}

export interface SeedStoryChapter {
  code: string
  version: number
  /** 入口节点 code */
  entry: string
  coverAssetId?: string
  /** 章节解锁条件 */
  unlock?: SeedStoryCondition[]
  nodes: SeedStoryNode[]
  endings: SeedStoryEnding[]
}

/** 与 src/game/assets/types.ts 的 GameAsset 对应 */
export interface SeedAsset {
  assetId: string
  assetType: string
  name: string
  description: string
  filePath: string
  width: number
  height: number
  version: number
  status: string
  characterId?: string
  sceneId?: string
  storyId?: string
  chapterId?: string
}

export interface SeedHistoricalEventCharacter {
  id: string
  name: string
}

export interface SeedHistoricalEvent {
  id: string
  title: string
  /** 发生日期（YYYY-MM-DD，公历，无时区） */
  eventDate: string
  category: string
  importance: string
  summary: string
  content: string
  historicalSignificance: string
  /** 卷首插画：相对站点根目录的图片路径；缺省表示无图 */
  image?: string
  /** 插画替代文本：有图时必填 */
  imageAlt?: string
  /** 插画题注（可选） */
  imageCaption?: string
  relatedCharacters: SeedHistoricalEventCharacter[]
  relatedEventIds: string[]
  status: 'draft' | 'published'
  eventStatus: 'occurred' | 'ongoing' | 'upcoming'
  createdAt?: string
  updatedAt?: string
}

/** 商品目录：价格以分为单位；按 code 幂等 upsert */
export interface SeedProduct {
  code: string
  kind: 'chapter' | 'membership' | 'support'
  name: string
  description: string
  priceCents: number
  currency: string
  chapterId?: string
  durationDays?: number
  status: ContentStatus
}

export interface SeedContent {
  chapters: SeedChapter[]
  scenes: SeedScene[]
  characters: SeedCharacter[]
  clues: SeedClue[]
  endings: SeedEnding[]
  pendingPlaceholders: SeedPlaceholder[]
  /** 剧情章节（节点 / 选项 / 条件 / 效果 / 结局） */
  storyChapters?: SeedStoryChapter[]
  /** 图片资产清单（可为空清单） */
  assets?: SeedAsset[]
  /** 历史大事件档案（未提供时不改动库中已有条目） */
  historicalEvents?: SeedHistoricalEvent[]
  /** 技能目录（未提供时不改动库中已有条目） */
  skills?: SeedSkill[]
  /** 商品目录（未提供时不改动库中已有条目） */
  products?: SeedProduct[]
}

export interface SeedCounts {
  chapters: number
  scenes: number
  characters: number
  clues: number
  endings: number
  placeholders: number
  storyChapters: number
  nodes: number
  assets: number
  historicalEvents: number
  skills: number
  products: number
}

const deleteOwned = async (tx: Queryable, ownerIds: string[]): Promise<void> => {
  if (ownerIds.length === 0) return
  await tx.query("DELETE FROM story_conditions WHERE owner_type IN ('node','choice') AND owner_id = ANY($1::uuid[])", [
    ownerIds,
  ])
  await tx.query("DELETE FROM story_effects WHERE owner_type IN ('node','choice') AND owner_id = ANY($1::uuid[])", [
    ownerIds,
  ])
}

async function replaceOwned(
  tx: Queryable,
  ownerType: 'node' | 'choice',
  ownerId: string,
  conditions: SeedStoryCondition[],
  effects: SeedStoryEffect[],
): Promise<void> {
  await tx.query('DELETE FROM story_conditions WHERE owner_type = $1 AND owner_id = $2', [ownerType, ownerId])
  let sort = 0
  for (const c of conditions) {
    await tx.query(
      `INSERT INTO story_conditions (owner_type, owner_id, kind, subject, operator, value, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [ownerType, ownerId, c.kind, c.subject, c.operator, JSON.stringify(c.value ?? null), sort++],
    )
  }
  await tx.query('DELETE FROM story_effects WHERE owner_type = $1 AND owner_id = $2', [ownerType, ownerId])
  sort = 0
  for (const e of effects) {
    await tx.query(
      `INSERT INTO story_effects (owner_type, owner_id, kind, subject, value, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [ownerType, ownerId, e.kind, e.subject ?? '', JSON.stringify(e.value ?? null), sort++],
    )
  }
}

/** 剧情章节：节点 / 选项 / 条件 / 效果 / 章节解锁条件 */
async function seedStoryChapter(
  tx: Queryable,
  chapter: SeedStoryChapter,
  chapterId: string,
  characterIds: Map<string, string>,
  sceneIds: Map<string, string>,
): Promise<number> {
  // 节点写入剧情数据声明的版本；作者已发布的更高版本不受影响
  const version = Math.max(1, Math.trunc(chapter.version))
  await tx.query(
    `INSERT INTO chapter_versions (chapter_id, version, status) VALUES ($1, $2, 'published')
     ON CONFLICT (chapter_id, version) DO NOTHING`,
    [chapterId, version],
  )

  const nodeIds = new Map<string, string>()
  let sort = 0
  for (const node of chapter.nodes) {
    const speakerId = node.speaker ? (characterIds.get(node.speaker) ?? null) : null
    if (node.speaker && !speakerId) throw new Error(`节点 ${node.code} 引用了不存在的人物 ${node.speaker}`)
    const sceneId = node.sceneId ? (sceneIds.get(node.sceneId) ?? null) : null
    if (node.sceneId && !sceneId) throw new Error(`节点 ${node.code} 引用了不存在的场景 ${node.sceneId}`)

    // 按 code upsert：保留节点 id，玩家当前位置与进度不受影响
    const r = await tx.query<{ id: string }>(
      `INSERT INTO story_nodes
         (chapter_id, version, code, type, text, speaker_character_id, scene_id, is_entry, sort_order, origin, status, visual)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'published',$11)
       ON CONFLICT (chapter_id, version, code) DO UPDATE SET
         type = EXCLUDED.type, text = EXCLUDED.text, speaker_character_id = EXCLUDED.speaker_character_id,
         scene_id = EXCLUDED.scene_id, is_entry = EXCLUDED.is_entry, sort_order = EXCLUDED.sort_order,
         origin = EXCLUDED.origin, status = 'published', visual = EXCLUDED.visual, updated_at = now()
       RETURNING id`,
      [
        chapterId,
        version,
        node.code,
        node.type,
        node.text,
        speakerId,
        sceneId,
        node.entry === true || chapter.entry === node.code,
        sort++,
        node.origin,
        JSON.stringify(node.visual ?? {}),
      ],
    )
    nodeIds.set(node.code, r.rows[0].id)
  }

  for (const node of chapter.nodes) {
    const nodeId = nodeIds.get(node.code) as string
    const existing = await tx.query<{ id: string; kind: string; code: string }>(
      'SELECT id, kind, code FROM story_choices WHERE node_id = $1',
      [nodeId],
    )
    const keep = new Set<string>()
    const choiceIds: { id: string; choice: SeedStoryChoice }[] = []
    let choiceSort = 0
    for (const choice of node.choices) {
      const targetId = nodeIds.get(choice.target)
      if (!targetId) {
        throw new Error(`节点 ${node.code} 的出口 ${choice.code} 指向不存在的节点 ${choice.target}`)
      }
      const inserted = await tx.query<{ id: string }>(
        `INSERT INTO story_choices (node_id, kind, code, label, target_node_id, sort_order, origin)
         VALUES ($1,$2,$3,$4,$5,$6,$7)
         ON CONFLICT (node_id, kind, code) DO UPDATE SET
           label = EXCLUDED.label, target_node_id = EXCLUDED.target_node_id,
           sort_order = EXCLUDED.sort_order, origin = EXCLUDED.origin
         RETURNING id`,
        [nodeId, choice.kind, choice.code, choice.label, targetId, choiceSort++, choice.origin ?? 'canon'],
      )
      keep.add(`${choice.kind}:${choice.code}`)
      choiceIds.push({ id: inserted.rows[0].id, choice })
    }

    // 本次未提供的出口连同其条件与效果一并清理
    const stale = existing.rows.filter((c) => !keep.has(`${c.kind}:${c.code}`)).map((c) => c.id)
    if (stale.length > 0) {
      await deleteOwned(tx, stale)
      await tx.query('DELETE FROM story_choices WHERE id = ANY($1::uuid[])', [stale])
    }

    await replaceOwned(tx, 'node', nodeId, node.conditions ?? [], node.effects ?? [])
    for (const { id, choice } of choiceIds) {
      await replaceOwned(tx, 'choice', id, choice.conditions ?? [], choice.effects ?? [])
    }
  }

  // 章节解锁条件
  await tx.query("DELETE FROM story_conditions WHERE owner_type = 'chapter' AND owner_id = $1", [chapterId])
  let unlockSort = 0
  for (const c of chapter.unlock ?? []) {
    await tx.query(
      `INSERT INTO story_conditions (owner_type, owner_id, kind, subject, operator, value, sort_order)
       VALUES ('chapter', $1, $2, $3, $4, $5, $6)`,
      [chapterId, c.kind, c.subject, c.operator, JSON.stringify(c.value ?? null), unlockSort++],
    )
  }

  await tx.query(
    `UPDATE story_chapters
     SET playable = true, cover_asset_id = coalesce($2, cover_asset_id), updated_at = now()
     WHERE id = $1`,
    [chapterId, chapter.coverAssetId ?? null],
  )

  return chapter.nodes.length
}

/** 资产清单 upsert：file_path 或尺寸变化时版本 +1 并写历史行；状态以清单为准 */
async function seedAssets(
  tx: Queryable,
  assets: SeedAsset[],
  ids: { characterIds: Map<string, string>; sceneIds: Map<string, string>; chapterIds: Map<string, string>; storyId: string },
): Promise<void> {
  for (const asset of assets) {
    const characterId = asset.characterId ? (ids.characterIds.get(asset.characterId) ?? null) : null
    const sceneId = asset.sceneId ? (ids.sceneIds.get(asset.sceneId) ?? null) : null
    const chapterId = asset.chapterId ? (ids.chapterIds.get(asset.chapterId) ?? null) : null
    const storyId = asset.storyId ? ids.storyId : null

    const existing = await tx.query<{
      id: string
      version: number
      file_path: string | null
      width: number | null
      height: number | null
    }>('SELECT id, version, file_path, width, height FROM game_assets WHERE asset_id = $1', [asset.assetId])
    const row = existing.rows[0]

    if (!row) {
      const inserted = await tx.query<{ id: string }>(
        `INSERT INTO game_assets
           (asset_id, asset_type, name, description, file_path, width, height, version, status,
            character_id, scene_id, story_id, chapter_id)
         VALUES ($1,$2,$3,$4,$5,$6,$7,1,$8,$9,$10,$11,$12)
         RETURNING id`,
        [
          asset.assetId,
          asset.assetType,
          asset.name,
          asset.description,
          asset.filePath,
          asset.width,
          asset.height,
          asset.status,
          characterId,
          sceneId,
          storyId,
          chapterId,
        ],
      )
      await tx.query(
        `INSERT INTO game_asset_versions (asset_id, version, file_path, width, height, status, note)
         VALUES ($1, 1, $2, $3, $4, $5, '清单登记')`,
        [inserted.rows[0].id, asset.filePath, asset.width, asset.height, asset.status],
      )
      continue
    }

    const changed = row.file_path !== asset.filePath || row.width !== asset.width || row.height !== asset.height
    const nextVersion = changed ? row.version + 1 : row.version
    await tx.query(
      `UPDATE game_assets SET
         asset_type = $2, name = $3, description = $4, file_path = $5, width = $6, height = $7,
         version = $8, status = $9, character_id = $10, scene_id = $11, story_id = $12, chapter_id = $13,
         deleted_at = NULL, updated_at = now()
       WHERE id = $1`,
      [
        row.id,
        asset.assetType,
        asset.name,
        asset.description,
        asset.filePath,
        asset.width,
        asset.height,
        nextVersion,
        asset.status,
        characterId,
        sceneId,
        storyId,
        chapterId,
      ],
    )
    if (changed) {
      await tx.query(
        `INSERT INTO game_asset_versions (asset_id, version, file_path, width, height, status, note)
         VALUES ($1, $2, $3, $4, $5, $6, '清单更新')
         ON CONFLICT (asset_id, version) DO NOTHING`,
        [row.id, nextVersion, asset.filePath, asset.width, asset.height, asset.status],
      )
    }
  }
}

/** 历史大事件日期必须是真实存在的公历日期（YYYY-MM-DD） */
function isValidEventDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return false
  const probe = new Date(Date.UTC(year, month - 1, day))
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day
}

/**
 * 历史大事件：按 code 幂等 upsert。
 * - 字段（含卷首插画 image / imageAlt / imageCaption）与软删除标记均无变化时不触发 UPDATE，行 id / created_at / updated_at 保持不变；
 * - 被软删除的条目重新种子时恢复 deleted_at = NULL 并刷新 updated_at。
 */
async function seedHistoricalEvents(
  tx: Queryable,
  events: SeedHistoricalEvent[],
  characterIds: Map<string, string>,
): Promise<void> {
  for (const event of events) {
    if (!isValidEventDate(event.eventDate)) {
      throw new Error(`历史事件 ${event.id} 的日期 ${event.eventDate} 不是合法的 YYYY-MM-DD`)
    }
    const relatedCharacters = event.relatedCharacters ?? []
    for (const character of relatedCharacters) {
      if (!characterIds.has(character.id)) {
        throw new Error(`历史事件 ${event.id} 引用了不存在的人物 ${character.id}`)
      }
    }

    // 插画：空串按无图处理；有图必有替代文本，无图不得残留题注（与 0004 的 CHECK 约束一致）
    const image = event.image?.trim() || null
    const imageAlt = event.imageAlt?.trim() || null
    const imageCaption = event.imageCaption?.trim() || null
    if (image && !imageAlt) {
      throw new Error(`历史事件 ${event.id} 有插画但缺少替代文本 imageAlt`)
    }
    if (!image && (imageAlt || imageCaption)) {
      throw new Error(`历史事件 ${event.id} 没有插画却填写了 imageAlt 或 imageCaption`)
    }

    await tx.query(
      `INSERT INTO historical_events
         (code, title, event_date, category, importance, summary, content, historical_significance,
          related_characters, related_event_ids, event_status, status, created_at, updated_at,
          image, image_alt, image_caption)
       VALUES ($1,$2,$3::date,$4,$5,$6,$7,$8,$9::jsonb,$10::text[],$11,$12,
               coalesce($13::timestamptz, now()), coalesce($14::timestamptz, $13::timestamptz, now()),
               $15,$16,$17)
       ON CONFLICT (code) DO UPDATE SET
         title = EXCLUDED.title, event_date = EXCLUDED.event_date, category = EXCLUDED.category,
         importance = EXCLUDED.importance, summary = EXCLUDED.summary, content = EXCLUDED.content,
         historical_significance = EXCLUDED.historical_significance,
         related_characters = EXCLUDED.related_characters,
         related_event_ids = EXCLUDED.related_event_ids,
         event_status = EXCLUDED.event_status, status = EXCLUDED.status,
         image = EXCLUDED.image, image_alt = EXCLUDED.image_alt, image_caption = EXCLUDED.image_caption,
         deleted_at = NULL, updated_at = now()
       WHERE historical_events.deleted_at IS NOT NULL
          OR historical_events.title IS DISTINCT FROM EXCLUDED.title
          OR historical_events.event_date IS DISTINCT FROM EXCLUDED.event_date
          OR historical_events.category IS DISTINCT FROM EXCLUDED.category
          OR historical_events.importance IS DISTINCT FROM EXCLUDED.importance
          OR historical_events.summary IS DISTINCT FROM EXCLUDED.summary
          OR historical_events.content IS DISTINCT FROM EXCLUDED.content
          OR historical_events.historical_significance IS DISTINCT FROM EXCLUDED.historical_significance
          OR historical_events.related_characters IS DISTINCT FROM EXCLUDED.related_characters
          OR historical_events.related_event_ids IS DISTINCT FROM EXCLUDED.related_event_ids
          OR historical_events.event_status IS DISTINCT FROM EXCLUDED.event_status
          OR historical_events.status IS DISTINCT FROM EXCLUDED.status
          OR historical_events.image IS DISTINCT FROM EXCLUDED.image
          OR historical_events.image_alt IS DISTINCT FROM EXCLUDED.image_alt
          OR historical_events.image_caption IS DISTINCT FROM EXCLUDED.image_caption`,
      [
        event.id,
        event.title,
        event.eventDate,
        event.category,
        event.importance,
        event.summary,
        event.content,
        event.historicalSignificance,
        JSON.stringify(relatedCharacters),
        event.relatedEventIds ?? [],
        event.eventStatus,
        event.status,
        event.createdAt ?? null,
        event.updatedAt ?? null,
        image,
        imageAlt,
        imageCaption,
      ],
    )
  }
}

/**
 * 技能目录：技能定义、等级曲线与解锁条件。
 * 解锁条件复用 story_conditions（owner_type = 'skill'），与剧情条件同一套求值。
 */
async function seedSkills(
  tx: Queryable,
  skills: SeedSkill[],
  characterIds: Map<string, string>,
  storyId: string,
): Promise<number> {
  let sort = 0
  for (const skill of skills) {
    const characterId = skill.characterId ? (characterIds.get(skill.characterId) ?? null) : null
    if (skill.characterId && !characterId) {
      throw new Error(`技能 ${skill.id} 引用了不存在的人物 ${skill.characterId}`)
    }
    const r = await tx.query<{ id: string }>(
      `INSERT INTO story_skills
         (story_id, code, title, description, character_id, kind, resource_code, unlock_hint,
          power_variable, damage_power_weight, heal_power_weight, status, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
       ON CONFLICT (code) DO UPDATE SET
         title = EXCLUDED.title, description = EXCLUDED.description,
         character_id = EXCLUDED.character_id, kind = EXCLUDED.kind,
         resource_code = EXCLUDED.resource_code, unlock_hint = EXCLUDED.unlock_hint,
         power_variable = EXCLUDED.power_variable,
         damage_power_weight = EXCLUDED.damage_power_weight,
         heal_power_weight = EXCLUDED.heal_power_weight,
         status = EXCLUDED.status, sort_order = EXCLUDED.sort_order,
         deleted_at = NULL, updated_at = now()
       RETURNING id`,
      [
        storyId,
        skill.id,
        skill.name,
        skill.description,
        characterId,
        skill.kind,
        skill.resourceCode,
        skill.unlockHint,
        skill.powerVariable,
        skill.damagePowerWeight,
        skill.healPowerWeight,
        skill.status ?? 'published',
        sort++,
      ],
    )
    const skillId = r.rows[0].id

    for (const level of skill.levels) {
      await tx.query(
        `INSERT INTO story_skill_levels (skill_id, level, damage, heal, cooldown, cost)
         VALUES ($1,$2,$3,$4,$5,$6)
         ON CONFLICT (skill_id, level) DO UPDATE SET
           damage = EXCLUDED.damage, heal = EXCLUDED.heal,
           cooldown = EXCLUDED.cooldown, cost = EXCLUDED.cost, updated_at = now()`,
        [skillId, level.level, level.damage, level.heal, level.cooldown, level.cost],
      )
    }

    await tx.query('DELETE FROM story_conditions WHERE owner_type = $1 AND owner_id = $2', ['skill', skillId])
    let conditionSort = 0
    for (const condition of skill.unlock) {
      await tx.query(
        `INSERT INTO story_conditions (owner_type, owner_id, kind, subject, operator, value, sort_order)
         VALUES ('skill', $1, $2, $3, $4, $5, $6)`,
        [
          skillId,
          condition.kind,
          condition.subject,
          condition.operator,
          JSON.stringify(condition.value ?? null),
          conditionSort++,
        ],
      )
    }
  }
  return skills.length
}

/**
 * 商品目录：按 code 幂等 upsert。
 * 已有订单引用商品 code（外键 RESTRICT），因此只增改、不删除；下架用 status = retired。
 */
async function seedProducts(tx: Queryable, products: SeedProduct[]): Promise<number> {
  let sort = 0
  for (const product of products) {
    if (product.kind === 'chapter' && !product.chapterId) {
      throw new Error(`章节商品 ${product.code} 缺少 chapterId`)
    }
    if (product.kind === 'membership' && !product.durationDays) {
      throw new Error(`会员商品 ${product.code} 缺少 durationDays`)
    }
    await tx.query(
      `INSERT INTO commerce_products
         (code, kind, title, description, price_cents, currency, chapter_code, duration_days, status, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (code) DO UPDATE SET
         kind = EXCLUDED.kind, title = EXCLUDED.title, description = EXCLUDED.description,
         price_cents = EXCLUDED.price_cents, currency = EXCLUDED.currency,
         chapter_code = EXCLUDED.chapter_code, duration_days = EXCLUDED.duration_days,
         status = EXCLUDED.status, sort_order = EXCLUDED.sort_order, updated_at = now()`,
      [
        product.code,
        product.kind,
        product.name,
        product.description,
        product.priceCents,
        product.currency,
        product.chapterId ?? null,
        product.durationDays ?? null,
        product.status,
        sort++,
      ],
    )
  }
  return products.length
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

  const historicalEvents = content.historicalEvents ?? []
  await seedHistoricalEvents(tx, historicalEvents, characterIds)

  const chapterIds = new Map<string, string>()
  sort = 0
  for (const c of content.chapters) {
    const r = await tx.query<{ id: string }>(
      `INSERT INTO story_chapters
         (story_id, code, number_label, title, source_chapter_id, cover, cover_alt, summary, status, version, playable, note, sort_order, published_at, cover_asset_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,
               CASE WHEN $9 = 'published' THEN now() ELSE NULL END,
               CASE WHEN $14 THEN $15 ELSE NULL END)
       ON CONFLICT (story_id, code) DO UPDATE SET
         number_label = EXCLUDED.number_label, title = EXCLUDED.title,
         source_chapter_id = EXCLUDED.source_chapter_id, cover = EXCLUDED.cover, cover_alt = EXCLUDED.cover_alt,
         summary = EXCLUDED.summary, status = EXCLUDED.status,
         version = GREATEST(story_chapters.version, EXCLUDED.version),
         playable = EXCLUDED.playable, note = EXCLUDED.note, sort_order = EXCLUDED.sort_order,
         cover_asset_id = CASE WHEN $14 THEN $15 ELSE story_chapters.cover_asset_id END,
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
        c.coverAssetId !== undefined,
        c.coverAssetId ?? null,
      ],
    )
    const chapterId = r.rows[0].id
    chapterIds.set(c.id, chapterId)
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
      `INSERT INTO story_clues
         (story_id, code, title, summary, source, scene_id, status, sort_order, image_asset_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8, CASE WHEN $9 THEN $10 ELSE NULL END)
       ON CONFLICT (code) DO UPDATE SET
         title = EXCLUDED.title, summary = EXCLUDED.summary, source = EXCLUDED.source,
         scene_id = EXCLUDED.scene_id, status = EXCLUDED.status, sort_order = EXCLUDED.sort_order,
         image_asset_id = CASE WHEN $9 THEN $10 ELSE story_clues.image_asset_id END,
         deleted_at = NULL, updated_at = now()
       RETURNING id`,
      [
        storyId,
        c.id,
        c.title,
        c.summary,
        c.source,
        sceneId,
        c.status,
        sort++,
        c.imageAssetId !== undefined,
        c.imageAssetId ?? null,
      ],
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

  // 结局：目录结局与剧情章节结局合并（后者带结局插画 assetId）
  const endings = new Map<string, SeedEnding>()
  for (const e of content.endings) endings.set(e.id, e)
  for (const chapter of content.storyChapters ?? []) {
    for (const e of chapter.endings) {
      endings.set(e.code, {
        id: e.code,
        title: e.title,
        kind: e.kind,
        description: e.description,
        status: endings.get(e.code)?.status ?? 'published',
        illustrationAssetId: e.illustrationAssetId,
      })
    }
  }
  sort = 0
  for (const e of endings.values()) {
    await tx.query(
      `INSERT INTO story_endings
         (story_id, code, title, kind, description, status, sort_order, illustration_asset_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7, CASE WHEN $8 THEN $9 ELSE NULL END)
       ON CONFLICT (code) DO UPDATE SET
         title = EXCLUDED.title, kind = EXCLUDED.kind, description = EXCLUDED.description,
         status = EXCLUDED.status, sort_order = EXCLUDED.sort_order,
         illustration_asset_id = CASE WHEN $8 THEN $9 ELSE story_endings.illustration_asset_id END,
         deleted_at = NULL, updated_at = now()`,
      [
        storyId,
        e.id,
        e.title,
        e.kind,
        e.description,
        e.status,
        sort++,
        e.illustrationAssetId !== undefined,
        e.illustrationAssetId ?? null,
      ],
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

  const storyChapters = content.storyChapters ?? []
  let nodeCount = 0
  for (const chapter of storyChapters) {
    const chapterId = chapterIds.get(chapter.code)
    if (!chapterId) throw new Error(`剧情章节 ${chapter.code} 未在章节目录中登记`)
    nodeCount += await seedStoryChapter(tx, chapter, chapterId, characterIds, sceneIds)
  }

  const skills = content.skills ?? []
  const skillCount = await seedSkills(tx, skills, characterIds, storyId)

  const productCount = await seedProducts(tx, content.products ?? [])

  // 清单为空时跳过，不报错
  const assets = content.assets ?? []
  if (assets.length > 0) {
    await seedAssets(tx, assets, { characterIds, sceneIds, chapterIds, storyId })
  }

  return {
    chapters: content.chapters.length,
    scenes: content.scenes.length,
    characters: content.characters.length,
    clues: content.clues.length,
    endings: endings.size,
    placeholders: content.pendingPlaceholders.length,
    storyChapters: storyChapters.length,
    nodes: nodeCount,
    assets: assets.length,
    historicalEvents: historicalEvents.length,
    skills: skillCount,
    products: productCount,
  }
}
