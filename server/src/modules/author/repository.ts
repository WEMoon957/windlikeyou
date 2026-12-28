import type { Queryable } from '../../database/client'
import { STORY_SLUG } from '../../database/seedContent'
import { AppError } from '../../errors'
import { canonicalJson, sha256 } from '../../utils/crypto'

export interface ConditionView {
  kind: string
  subject: string
  operator: string
  value: unknown
}

export interface EffectView {
  kind: string
  subject: string
  value: unknown
}

export interface AuthorChoiceView {
  code: string
  kind: string
  label: string
  target: string
  origin: string
  conditions: ConditionView[]
  effects: EffectView[]
}

export interface AuthorNodeView {
  code: string
  type: string
  text: string
  origin: string
  status: string
  speaker: string | null
  sceneId: string | null
  entry: boolean
  visual: unknown
  conditions: ConditionView[]
  effects: EffectView[]
  choices: AuthorChoiceView[]
}

export interface AuthorChapterVersionView {
  version: number
  status: string
  nodeCount: number
  publishedAt: string | null
}

export interface AuthorChapterView {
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
  coverAssetId: string | null
  publishedAt: string | null
  conditions: ConditionView[]
  versions: AuthorChapterVersionView[]
}

export interface UpsertNodeInput {
  code: string
  type: string
  text: string
  origin: 'canon' | 'original'
  status?: string
  speaker?: string
  sceneId?: string
  entry?: boolean
  visual?: unknown
  conditions?: ConditionView[]
  effects?: EffectView[]
  choices: {
    code: string
    kind: string
    label: string
    target: string
    origin: 'canon' | 'original'
    conditions?: ConditionView[]
    effects?: EffectView[]
  }[]
}

export interface UpdateChapterInput {
  title?: string
  summary?: string
  note?: string
  playable?: boolean
  coverAssetId?: string | null
  conditions?: ConditionView[]
}

interface ChapterRow {
  id: string
  code: string
  number_label: string
  title: string
  source_chapter_id: string | null
  cover: string
  cover_alt: string
  summary: string
  note: string
  status: string
  version: number
  playable: boolean
  cover_asset_id: string | null
  published_at: Date | string | null
}

const CHAPTER_SELECT = `
  SELECT c.id, c.code, c.number_label, c.title, c.source_chapter_id, c.cover, c.cover_alt,
         c.summary, c.note, c.status, c.version, c.playable, c.cover_asset_id, c.published_at
  FROM story_chapters c
  JOIN stories s ON s.id = c.story_id AND s.slug = $1`

const toIso = (value: Date | string | null): string | null =>
  value === null ? null : value instanceof Date ? value.toISOString() : String(value)

async function loadChapterRow(tx: Queryable, code: string): Promise<ChapterRow> {
  const { rows } = await tx.query<ChapterRow>(`${CHAPTER_SELECT} WHERE c.code = $2 AND c.deleted_at IS NULL`, [
    STORY_SLUG,
    code,
  ])
  const row = rows[0]
  if (!row) throw new AppError('NOT_FOUND', `章节 ${code} 不存在`)
  return row
}

async function loadOwnedConditions(
  db: Queryable,
  ownerType: string,
  ownerIds: string[],
): Promise<Map<string, ConditionView[]>> {
  const map = new Map<string, ConditionView[]>()
  if (ownerIds.length === 0) return map
  const { rows } = await db.query<ConditionView & { owner_id: string }>(
    `SELECT owner_id, kind, subject, operator, value FROM story_conditions
     WHERE owner_type = $1 AND owner_id = ANY($2::uuid[]) ORDER BY sort_order`,
    [ownerType, ownerIds],
  )
  for (const row of rows) {
    const list = map.get(row.owner_id) ?? []
    list.push({ kind: row.kind, subject: row.subject, operator: row.operator, value: row.value })
    map.set(row.owner_id, list)
  }
  return map
}

async function loadOwnedEffects(
  db: Queryable,
  ownerType: string,
  ownerIds: string[],
): Promise<Map<string, EffectView[]>> {
  const map = new Map<string, EffectView[]>()
  if (ownerIds.length === 0) return map
  const { rows } = await db.query<EffectView & { owner_id: string }>(
    `SELECT owner_id, kind, subject, value FROM story_effects
     WHERE owner_type = $1 AND owner_id = ANY($2::uuid[]) ORDER BY sort_order`,
    [ownerType, ownerIds],
  )
  for (const row of rows) {
    const list = map.get(row.owner_id) ?? []
    list.push({ kind: row.kind, subject: row.subject, value: row.value })
    map.set(row.owner_id, list)
  }
  return map
}

async function replaceConditions(
  tx: Queryable,
  ownerType: 'node' | 'choice' | 'chapter',
  ownerId: string,
  conditions: ConditionView[],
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
}

async function replaceEffects(
  tx: Queryable,
  ownerType: 'node' | 'choice',
  ownerId: string,
  effects: EffectView[],
): Promise<void> {
  await tx.query('DELETE FROM story_effects WHERE owner_type = $1 AND owner_id = $2', [ownerType, ownerId])
  let sort = 0
  for (const e of effects) {
    await tx.query(
      `INSERT INTO story_effects (owner_type, owner_id, kind, subject, value, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [ownerType, ownerId, e.kind, e.subject, JSON.stringify(e.value ?? null), sort++],
    )
  }
}

/** 删除一组 owner（节点 / 选项）名下的条件与效果 */
async function deleteOwned(tx: Queryable, ownerIds: string[]): Promise<void> {
  if (ownerIds.length === 0) return
  await tx.query("DELETE FROM story_conditions WHERE owner_type IN ('node','choice') AND owner_id = ANY($1::uuid[])", [
    ownerIds,
  ])
  await tx.query("DELETE FROM story_effects WHERE owner_type IN ('node','choice') AND owner_id = ANY($1::uuid[])", [
    ownerIds,
  ])
}

async function ensureChapterVersion(tx: Queryable, chapterId: string, version: number, status: string): Promise<void> {
  await tx.query(
    `INSERT INTO chapter_versions (chapter_id, version, status) VALUES ($1, $2, $3)
     ON CONFLICT (chapter_id, version) DO NOTHING`,
    [chapterId, version, status],
  )
}

interface DraftNode {
  id: string
  code: string
  type: string
  text: string
  origin: string
  status: string
  is_entry: boolean
  sort_order: number
  visual: unknown
  speaker_character_id: string | null
  scene_id: string | null
}

interface DraftChoice {
  id: string
  node_id: string
  kind: string
  code: string
  label: string
  origin: string
  sort_order: number
  target_node_id: string
}

/** 清空某个版本下的节点及其选项/条件/效果（只用于草稿版本或发布时的目标版本，绝不对线上版本调用） */
async function clearVersionNodes(tx: Queryable, chapterId: string, version: number): Promise<void> {
  const nodes = await tx.query<{ id: string }>('SELECT id FROM story_nodes WHERE chapter_id = $1 AND version = $2', [
    chapterId,
    version,
  ])
  const ids = nodes.rows.map((r) => r.id)
  if (ids.length === 0) return
  const choices = await tx.query<{ id: string }>(
    'SELECT id FROM story_choices WHERE node_id = ANY($1::uuid[]) OR target_node_id = ANY($1::uuid[])',
    [ids],
  )
  const choiceIds = choices.rows.map((r) => r.id)
  await deleteOwned(tx, [...ids, ...choiceIds])
  if (choiceIds.length > 0) {
    await tx.query('DELETE FROM story_choices WHERE id = ANY($1::uuid[])', [choiceIds])
  }
  await tx.query('DELETE FROM story_nodes WHERE id = ANY($1::uuid[])', [ids])
}

/**
 * 把节点图从一个版本复制到另一个版本（保留选项、条件、效果）。
 * - nodeStatus='published'：发布快照（首次发布复制到 version+1 时使用）；
 * - nodeStatus='preserve'：线上版本 → 草稿版本的工作副本，保留节点原状态。
 */
async function copyVersionNodes(
  tx: Queryable,
  chapterId: string,
  fromVersion: number,
  toVersion: number,
  nodeStatus: 'published' | 'preserve',
): Promise<number> {
  const nodeRows = await tx.query<DraftNode>(
    `SELECT id, code, type, text, origin, status, is_entry, sort_order, visual, speaker_character_id, scene_id
     FROM story_nodes WHERE chapter_id = $1 AND version = $2 ORDER BY sort_order, code`,
    [chapterId, fromVersion],
  )
  const nodes = nodeRows.rows
  const choiceRows = await tx.query<DraftChoice>(
    `SELECT c.id, c.node_id, c.kind, c.code, c.label, c.origin, c.sort_order, c.target_node_id
     FROM story_choices c JOIN story_nodes n ON n.id = c.node_id
     WHERE n.chapter_id = $1 AND n.version = $2 ORDER BY c.sort_order, c.code`,
    [chapterId, fromVersion],
  )
  const choices = choiceRows.rows

  await clearVersionNodes(tx, chapterId, toVersion)

  const idMap = new Map<string, string>()
  for (const node of nodes) {
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO story_nodes
         (chapter_id, version, code, type, text, speaker_character_id, scene_id, is_entry, sort_order, origin, status, visual)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
      [
        chapterId,
        toVersion,
        node.code,
        node.type,
        node.text,
        node.speaker_character_id,
        node.scene_id,
        node.is_entry,
        node.sort_order,
        node.origin,
        nodeStatus === 'published' ? 'published' : node.status,
        JSON.stringify(node.visual ?? {}),
      ],
    )
    idMap.set(node.id, inserted.rows[0].id)
  }

  for (const choice of choices) {
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO story_choices (node_id, kind, code, label, target_node_id, sort_order, origin)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        idMap.get(choice.node_id),
        choice.kind,
        choice.code,
        choice.label,
        idMap.get(choice.target_node_id),
        choice.sort_order,
        choice.origin,
      ],
    )
    idMap.set(choice.id, inserted.rows[0].id)
  }

  for (const ownerType of ['node', 'choice'] as const) {
    const oldIds = ownerType === 'node' ? nodes.map((n) => n.id) : choices.map((c) => c.id)
    if (oldIds.length === 0) continue
    const conditionRows = await tx.query<ConditionView & { owner_id: string; sort_order: number }>(
      `SELECT owner_id, kind, subject, operator, value, sort_order FROM story_conditions
       WHERE owner_type = $1 AND owner_id = ANY($2::uuid[]) ORDER BY sort_order`,
      [ownerType, oldIds],
    )
    for (const row of conditionRows.rows) {
      const ownerId = idMap.get(row.owner_id)
      if (!ownerId) continue
      await tx.query(
        `INSERT INTO story_conditions (owner_type, owner_id, kind, subject, operator, value, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [ownerType, ownerId, row.kind, row.subject, row.operator, JSON.stringify(row.value ?? null), row.sort_order],
      )
    }
    const effectRows = await tx.query<EffectView & { owner_id: string; sort_order: number }>(
      `SELECT owner_id, kind, subject, value, sort_order FROM story_effects
       WHERE owner_type = $1 AND owner_id = ANY($2::uuid[]) ORDER BY sort_order`,
      [ownerType, oldIds],
    )
    for (const row of effectRows.rows) {
      const ownerId = idMap.get(row.owner_id)
      if (!ownerId) continue
      await tx.query(
        `INSERT INTO story_effects (owner_type, owner_id, kind, subject, value, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [ownerType, ownerId, row.kind, row.subject, JSON.stringify(row.value ?? null), row.sort_order],
      )
    }
  }

  return nodes.length
}

/**
 * 作者编辑使用的版本：
 * - 未发布章节：当前 version 就是草稿，直接编辑；
 * - 已发布章节：线上 version 不可变，首次编辑时把它复制到 version+1 的 draft 版本，之后所有编辑落在 draft；
 * - 已下架章节：禁止继续编辑。
 */
async function editableVersionFor(tx: Queryable, chapter: ChapterRow): Promise<number> {
  if (chapter.status === 'retired') {
    throw new AppError('INVALID_STATUS_TRANSITION', '已下架章节不能再编辑', {
      from: chapter.status,
      to: 'edit',
    })
  }
  if (chapter.status !== 'published') {
    await ensureChapterVersion(tx, chapter.id, chapter.version, chapter.status)
    return chapter.version
  }

  const draftVersion = chapter.version + 1
  const existing = await tx.query<{ status: string }>(
    'SELECT status FROM chapter_versions WHERE chapter_id = $1 AND version = $2',
    [chapter.id, draftVersion],
  )
  if (existing.rows[0]) {
    if (existing.rows[0].status !== 'draft') {
      throw new AppError('VALIDATION_FAILED', `章节版本 ${draftVersion} 已存在且不是草稿，无法编辑`)
    }
    return draftVersion
  }

  await ensureChapterVersion(tx, chapter.id, draftVersion, 'draft')
  await copyVersionNodes(tx, chapter.id, chapter.version, draftVersion, 'preserve')
  return draftVersion
}

async function buildChapterView(db: Queryable, rows: ChapterRow[]): Promise<AuthorChapterView[]> {
  if (rows.length === 0) return []
  const chapterIds = rows.map((r) => r.id)
  const versionRows = await db.query<{
    chapter_id: string
    version: number
    status: string
    node_count: number
    published_at: Date | string | null
  }>(
    `SELECT chapter_id, version, status, node_count, published_at FROM chapter_versions
     WHERE chapter_id = ANY($1::uuid[]) ORDER BY version`,
    [chapterIds],
  )
  const conditions = await loadOwnedConditions(db, 'chapter', chapterIds)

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
    coverAssetId: r.cover_asset_id,
    publishedAt: toIso(r.published_at),
    conditions: conditions.get(r.id) ?? [],
    versions: versionRows.rows
      .filter((v) => v.chapter_id === r.id)
      .map((v) => ({
        version: v.version,
        status: v.status,
        nodeCount: v.node_count,
        publishedAt: toIso(v.published_at),
      })),
  }))
}

/** 全部章节（含草稿 / 待确认）与版本快照 */
export async function listAuthorChapters(db: Queryable): Promise<AuthorChapterView[]> {
  const { rows } = await db.query<ChapterRow>(`${CHAPTER_SELECT} WHERE c.deleted_at IS NULL ORDER BY c.sort_order, c.code`, [
    STORY_SLUG,
  ])
  return buildChapterView(db, rows)
}

export async function getAuthorChapter(db: Queryable, code: string): Promise<AuthorChapterView> {
  const row = await loadChapterRow(db, code)
  const views = await buildChapterView(db, [row])
  return views[0]
}

/** 更新章节元数据与解锁条件 */
export async function updateChapter(
  tx: Queryable,
  code: string,
  input: UpdateChapterInput,
): Promise<AuthorChapterView> {
  const chapter = await loadChapterRow(tx, code)
  await tx.query(
    `UPDATE story_chapters SET
       title = coalesce($2, title),
       summary = coalesce($3, summary),
       note = coalesce($4, note),
       playable = coalesce($5, playable),
       cover_asset_id = CASE WHEN $6::boolean THEN $7 ELSE cover_asset_id END,
       updated_at = now()
     WHERE id = $1`,
    [
      chapter.id,
      input.title ?? null,
      input.summary ?? null,
      input.note ?? null,
      input.playable ?? null,
      input.coverAssetId !== undefined,
      input.coverAssetId ?? null,
    ],
  )
  if (input.conditions) await replaceConditions(tx, 'chapter', chapter.id, input.conditions)
  return getAuthorChapter(tx, code)
}

const CHAPTER_FLOW: Record<string, string | null> = {
  draft: 'pending_author',
  pending_author: 'approved',
  approved: 'published',
  published: 'retired',
  retired: null,
}

/** 章节状态流转：draft → pending_author → approved → published → retired */
export async function changeChapterStatus(
  tx: Queryable,
  code: string,
  next: string,
  actorUserId?: string,
): Promise<AuthorChapterView> {
  const chapter = await loadChapterRow(tx, code)
  if (CHAPTER_FLOW[chapter.status] !== next) {
    throw new AppError('INVALID_STATUS_TRANSITION', `章节状态不能从 ${chapter.status} 变为 ${next}`, {
      from: chapter.status,
      to: next,
    })
  }
  // 发布是内容上线动作，不能只改 status 绕过图校验、版本快照与发布记录
  if (next === 'published') {
    if (!actorUserId) throw new AppError('FORBIDDEN', '发布章节需要作者身份')
    await publishChapter(tx, code, actorUserId)
    return getAuthorChapter(tx, code)
  }
  await tx.query('UPDATE story_chapters SET status = $2, updated_at = now() WHERE id = $1', [chapter.id, next])
  return getAuthorChapter(tx, code)
}

async function requireId(tx: Queryable, sql: string, code: string, what: string): Promise<string> {
  const { rows } = await tx.query<{ id: string }>(sql, [code])
  if (!rows[0]) throw new AppError('VALIDATION_FAILED', `引用了不存在的${what}：${code}`, { code })
  return rows[0].id
}

async function loadAuthorNode(
  tx: Queryable,
  chapterId: string,
  version: number,
  code: string,
): Promise<AuthorNodeView> {
  const nodeRows = await tx.query<{
    id: string
    code: string
    type: string
    text: string
    origin: string
    status: string
    is_entry: boolean
    visual: unknown
    speaker_code: string | null
    scene_code: string | null
  }>(
    `SELECT n.id, n.code, n.type, n.text, n.origin, n.status, n.is_entry, n.visual,
            ch.code AS speaker_code, sc.code AS scene_code
     FROM story_nodes n
     LEFT JOIN story_characters ch ON ch.id = n.speaker_character_id
     LEFT JOIN story_scenes sc ON sc.id = n.scene_id
     WHERE n.chapter_id = $1 AND n.version = $2 AND n.code = $3`,
    [chapterId, version, code],
  )
  const node = nodeRows.rows[0]
  if (!node) throw new AppError('NOT_FOUND', `节点 ${code} 不存在`)

  const choiceRows = await tx.query<{
    id: string
    code: string
    kind: string
    label: string
    origin: string
    target_code: string
  }>(
    `SELECT c.id, c.code, c.kind, c.label, c.origin, t.code AS target_code
     FROM story_choices c
     JOIN story_nodes t ON t.id = c.target_node_id
     WHERE c.node_id = $1 ORDER BY c.sort_order, c.code`,
    [node.id],
  )
  const choiceIds = choiceRows.rows.map((c) => c.id)
  const nodeConditions = await loadOwnedConditions(tx, 'node', [node.id])
  const nodeEffects = await loadOwnedEffects(tx, 'node', [node.id])
  const choiceConditions = await loadOwnedConditions(tx, 'choice', choiceIds)
  const choiceEffects = await loadOwnedEffects(tx, 'choice', choiceIds)

  return {
    code: node.code,
    type: node.type,
    text: node.text,
    origin: node.origin,
    status: node.status,
    speaker: node.speaker_code,
    sceneId: node.scene_code,
    entry: node.is_entry,
    visual: node.visual,
    conditions: nodeConditions.get(node.id) ?? [],
    effects: nodeEffects.get(node.id) ?? [],
    choices: choiceRows.rows.map((c) => ({
      code: c.code,
      kind: c.kind,
      label: c.label,
      target: c.target_code,
      origin: c.origin,
      conditions: choiceConditions.get(c.id) ?? [],
      effects: choiceEffects.get(c.id) ?? [],
    })),
  }
}

/** 在当前草稿版本内新增或更新节点（已发布章节自动复制出 version+1 草稿，不触碰线上版本） */
export async function upsertNode(tx: Queryable, chapterCode: string, input: UpsertNodeInput): Promise<AuthorNodeView> {
  const chapter = await loadChapterRow(tx, chapterCode)
  const version = await editableVersionFor(tx, chapter)

  const speakerId = input.speaker
    ? await requireId(tx, 'SELECT id FROM story_characters WHERE code = $1', input.speaker, '人物')
    : null
  const sceneId = input.sceneId
    ? await requireId(tx, 'SELECT id FROM story_scenes WHERE code = $1', input.sceneId, '场景')
    : null

  const seen = new Set<string>()
  for (const choice of input.choices) {
    const key = `${choice.kind}:${choice.code}`
    if (seen.has(key)) {
      throw new AppError('VALIDATION_FAILED', `节点 ${input.code} 的出口重复：${choice.kind}/${choice.code}`)
    }
    seen.add(key)
  }

  const targets = [...new Set(input.choices.map((c) => c.target))]
  const targetRows =
    targets.length > 0
      ? await tx.query<{ id: string; code: string }>(
          'SELECT id, code FROM story_nodes WHERE chapter_id = $1 AND version = $2 AND code = ANY($3::text[])',
          [chapter.id, version, targets],
        )
      : { rows: [] as { id: string; code: string }[] }
  const targetIds = new Map(targetRows.rows.map((r) => [r.code, r.id]))
  const invalidTargets = targets.filter((t) => !targetIds.has(t))
  if (invalidTargets.length > 0) {
    throw new AppError('VALIDATION_FAILED', '出口目标必须是本章同一版本内的节点', { invalidTargets })
  }

  const upserted = await tx.query<{ id: string }>(
    `INSERT INTO story_nodes
       (chapter_id, version, code, type, text, speaker_character_id, scene_id, is_entry, sort_order, origin, status, visual)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,
             (SELECT count(*) FROM story_nodes WHERE chapter_id = $1 AND version = $2), $9, $10, $11)
     ON CONFLICT (chapter_id, version, code) DO UPDATE SET
       type = EXCLUDED.type, text = EXCLUDED.text, speaker_character_id = EXCLUDED.speaker_character_id,
       scene_id = EXCLUDED.scene_id, is_entry = EXCLUDED.is_entry, origin = EXCLUDED.origin,
       status = EXCLUDED.status, visual = EXCLUDED.visual, updated_at = now()
     RETURNING id`,
    [
      chapter.id,
      version,
      input.code,
      input.type,
      input.text,
      speakerId,
      sceneId,
      input.entry ?? false,
      input.origin,
      input.status ?? 'draft',
      JSON.stringify(input.visual ?? {}),
    ],
  )
  const nodeId = upserted.rows[0].id

  const existing = await tx.query<{ id: string }>('SELECT id FROM story_choices WHERE node_id = $1', [nodeId])
  await deleteOwned(tx, [nodeId, ...existing.rows.map((r) => r.id)])
  await tx.query('DELETE FROM story_choices WHERE node_id = $1', [nodeId])

  let sort = 0
  for (const choice of input.choices) {
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO story_choices (node_id, kind, code, label, target_node_id, sort_order, origin)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [nodeId, choice.kind, choice.code, choice.label, targetIds.get(choice.target), sort++, choice.origin],
    )
    await replaceConditions(tx, 'choice', inserted.rows[0].id, choice.conditions ?? [])
    await replaceEffects(tx, 'choice', inserted.rows[0].id, choice.effects ?? [])
  }
  await replaceConditions(tx, 'node', nodeId, input.conditions ?? [])
  await replaceEffects(tx, 'node', nodeId, input.effects ?? [])

  return loadAuthorNode(tx, chapter.id, version, input.code)
}

/** 删除草稿版本中的节点；被其他出口引用时拒绝（已发布章节只改 version+1 草稿，不触碰线上版本） */
export async function deleteNode(
  tx: Queryable,
  chapterCode: string,
  nodeCode: string,
): Promise<{ deleted: true; code: string }> {
  const chapter = await loadChapterRow(tx, chapterCode)
  const version = await editableVersionFor(tx, chapter)
  const nodeRows = await tx.query<{ id: string }>(
    'SELECT id FROM story_nodes WHERE chapter_id = $1 AND version = $2 AND code = $3',
    [chapter.id, version, nodeCode],
  )
  const node = nodeRows.rows[0]
  if (!node) throw new AppError('NOT_FOUND', `节点 ${nodeCode} 不存在`)

  const referenced = await tx.query('SELECT 1 FROM story_choices WHERE target_node_id = $1 LIMIT 1', [node.id])
  if (referenced.rows.length > 0) {
    throw new AppError('NODE_REFERENCED', `节点 ${nodeCode} 仍被其他出口引用，不能删除`, { nodeCode })
  }

  const choices = await tx.query<{ id: string }>('SELECT id FROM story_choices WHERE node_id = $1', [node.id])
  await deleteOwned(tx, [node.id, ...choices.rows.map((r) => r.id)])
  await tx.query('DELETE FROM story_nodes WHERE id = $1', [node.id])

  return { deleted: true, code: nodeCode }
}

export interface PublishResult {
  chapterId: string
  version: number
  nodeCount: number
  publishedAt: string | null
}

const collectVisualAssetIds = (visual: unknown): string[] => {
  const v = (visual ?? {}) as { background?: string; illustration?: string; characters?: { assetId?: string }[] }
  const ids: string[] = []
  if (v.background) ids.push(v.background)
  if (v.illustration) ids.push(v.illustration)
  for (const character of v.characters ?? []) if (character?.assetId) ids.push(character.assetId)
  return ids
}

/**
 * 发布新版本：先做图校验（入口唯一、出口在本章、全部可达、无未确认节点、资产已过审），
 * 通过后把节点复制到 version+1，旧版本节点保留（玩家旧存档仍可读）。
 */
export async function publishChapter(
  tx: Queryable,
  chapterCode: string,
  actorUserId: string,
  note?: string,
): Promise<PublishResult> {
  const chapter = await loadChapterRow(tx, chapterCode)
  if (chapter.status === 'retired') {
    throw new AppError('INVALID_STATUS_TRANSITION', '已下架章节不能再发布', { from: chapter.status, to: 'published' })
  }

  // 未发布章节：校验当前草稿 version 并复制到 version+1 发布；
  // 已发布章节：线上 version 不可变，只能校验并发布 version+1 的草稿副本。
  const promotingDraft = chapter.status === 'published'
  const sourceVersion = promotingDraft ? chapter.version + 1 : chapter.version
  if (promotingDraft) {
    const draft = await tx.query<{ status: string }>(
      'SELECT status FROM chapter_versions WHERE chapter_id = $1 AND version = $2',
      [chapter.id, sourceVersion],
    )
    if (!draft.rows[0] || draft.rows[0].status !== 'draft') {
      throw new AppError('VALIDATION_FAILED', '当前没有待发布的草稿修改，请先编辑章节节点')
    }
  }

  const nodeRows = await tx.query<DraftNode>(
    `SELECT id, code, type, text, origin, status, is_entry, sort_order, visual, speaker_character_id, scene_id
     FROM story_nodes WHERE chapter_id = $1 AND version = $2 ORDER BY sort_order, code`,
    [chapter.id, sourceVersion],
  )
  const nodes = nodeRows.rows
  const nodeById = new Map(nodes.map((n) => [n.id, n]))
  const choiceRows = await tx.query<DraftChoice>(
    `SELECT c.id, c.node_id, c.kind, c.code, c.label, c.origin, c.sort_order, c.target_node_id
     FROM story_choices c JOIN story_nodes n ON n.id = c.node_id
     WHERE n.chapter_id = $1 AND n.version = $2 ORDER BY c.sort_order, c.code`,
    [chapter.id, sourceVersion],
  )
  const choices = choiceRows.rows

  const errors: string[] = []
  const entries = nodes.filter((n) => n.is_entry)
  if (entries.length === 0) errors.push('缺少入口节点')
  if (entries.length > 1) errors.push(`入口节点不唯一：${entries.map((n) => n.code).join(', ')}`)

  for (const choice of choices) {
    if (!nodeById.has(choice.target_node_id)) {
      const owner = nodeById.get(choice.node_id)
      errors.push(`节点 ${owner?.code ?? choice.node_id} 的出口 ${choice.code} 指向本章之外的节点`)
    }
  }

  const seen = new Set<string>()
  const queue = entries.map((n) => n.code)
  while (queue.length > 0) {
    const code = queue.shift() as string
    if (seen.has(code)) continue
    seen.add(code)
    for (const choice of choices) {
      const owner = nodeById.get(choice.node_id)
      if (owner?.code === code) {
        const target = nodeById.get(choice.target_node_id)
        if (target) queue.push(target.code)
      }
    }
  }
  for (const node of nodes) if (!seen.has(node.code)) errors.push(`节点 ${node.code} 从入口不可达`)
  for (const node of nodes) {
    if (node.status !== 'approved' && node.status !== 'published') {
      errors.push(`节点 ${node.code} 状态为 ${node.status}，不能发布`)
    }
  }

  const assetIds = [...new Set(nodes.flatMap((n) => collectVisualAssetIds(n.visual)))]
  const missingAssets: string[] = []
  if (assetIds.length > 0) {
    const { rows } = await tx.query<{ asset_id: string }>(
      `SELECT asset_id FROM game_assets
       WHERE deleted_at IS NULL AND status IN ('approved', 'published') AND asset_id = ANY($1::text[])`,
      [assetIds],
    )
    const playable = new Set(rows.map((r) => r.asset_id))
    for (const id of assetIds) if (!playable.has(id)) missingAssets.push(id)
    missingAssets.sort()
  }

  if (errors.length > 0 || missingAssets.length > 0) {
    throw new AppError('PUBLISH_REJECTED', '章节未通过发布校验', { errors, missingAssets })
  }

  const nextVersion = promotingDraft ? sourceVersion : chapter.version + 1
  const snapshot = sha256(
    canonicalJson({
      nodes: nodes.map((n) => [n.code, n.type, n.text, n.status]),
      choices: choices.map((c) => [nodeById.get(c.node_id)?.code, c.kind, c.code, nodeById.get(c.target_node_id)?.code]),
    }),
  ).slice(0, 32)

  await tx.query(
    `INSERT INTO chapter_versions (chapter_id, version, status, node_count, snapshot_hash, published_by, published_at)
     VALUES ($1, $2, 'published', $3, $4, $5, now())
     ON CONFLICT (chapter_id, version) DO UPDATE SET
       status = 'published', node_count = EXCLUDED.node_count, snapshot_hash = EXCLUDED.snapshot_hash,
       published_by = EXCLUDED.published_by, published_at = now()`,
    [chapter.id, nextVersion, nodes.length, snapshot, actorUserId],
  )

  // 目标版本若残留旧节点（未发布版本，不会被玩家读取），先清理再复制
  const leftovers = await tx.query<{ id: string }>('SELECT id FROM story_nodes WHERE chapter_id = $1 AND version = $2', [
    chapter.id,
    nextVersion,
  ])
  if (leftovers.rows.length > 0) {
    const leftoverIds = leftovers.rows.map((r) => r.id)
    const leftoverChoices = await tx.query<{ id: string }>(
      'SELECT id FROM story_choices WHERE node_id = ANY($1::uuid[]) OR target_node_id = ANY($1::uuid[])',
      [leftoverIds],
    )
    await deleteOwned(tx, [...leftoverIds, ...leftoverChoices.rows.map((r) => r.id)])
    await tx.query('DELETE FROM story_choices WHERE node_id = ANY($1::uuid[]) OR target_node_id = ANY($1::uuid[])', [
      leftoverIds,
    ])
    await tx.query('DELETE FROM story_nodes WHERE id = ANY($1::uuid[])', [leftoverIds])
  }

  const idMap = new Map<string, string>()
  for (const node of nodes) {
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO story_nodes
         (chapter_id, version, code, type, text, speaker_character_id, scene_id, is_entry, sort_order, origin, status, visual)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'published',$11) RETURNING id`,
      [
        chapter.id,
        nextVersion,
        node.code,
        node.type,
        node.text,
        node.speaker_character_id,
        node.scene_id,
        node.is_entry,
        node.sort_order,
        node.origin,
        JSON.stringify(node.visual ?? {}),
      ],
    )
    idMap.set(node.id, inserted.rows[0].id)
  }

  for (const choice of choices) {
    const inserted = await tx.query<{ id: string }>(
      `INSERT INTO story_choices (node_id, kind, code, label, target_node_id, sort_order, origin)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [
        idMap.get(choice.node_id),
        choice.kind,
        choice.code,
        choice.label,
        idMap.get(choice.target_node_id),
        choice.sort_order,
        choice.origin,
      ],
    )
    idMap.set(choice.id, inserted.rows[0].id)
  }

  for (const ownerType of ['node', 'choice'] as const) {
    const oldIds = ownerType === 'node' ? nodes.map((n) => n.id) : choices.map((c) => c.id)
    const conditionRows = await tx.query<ConditionView & { owner_id: string; sort_order: number }>(
      `SELECT owner_id, kind, subject, operator, value, sort_order FROM story_conditions
       WHERE owner_type = $1 AND owner_id = ANY($2::uuid[]) ORDER BY sort_order`,
      [ownerType, oldIds],
    )
    for (const row of conditionRows.rows) {
      const ownerId = idMap.get(row.owner_id)
      if (!ownerId) continue
      await tx.query(
        `INSERT INTO story_conditions (owner_type, owner_id, kind, subject, operator, value, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [ownerType, ownerId, row.kind, row.subject, row.operator, JSON.stringify(row.value ?? null), row.sort_order],
      )
    }
    const effectRows = await tx.query<EffectView & { owner_id: string; sort_order: number }>(
      `SELECT owner_id, kind, subject, value, sort_order FROM story_effects
       WHERE owner_type = $1 AND owner_id = ANY($2::uuid[]) ORDER BY sort_order`,
      [ownerType, oldIds],
    )
    for (const row of effectRows.rows) {
      const ownerId = idMap.get(row.owner_id)
      if (!ownerId) continue
      await tx.query(
        `INSERT INTO story_effects (owner_type, owner_id, kind, subject, value, sort_order)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [ownerType, ownerId, row.kind, row.subject, JSON.stringify(row.value ?? null), row.sort_order],
      )
    }
  }

  const updated = await tx.query<{ published_at: Date | string | null }>(
    `UPDATE story_chapters
     SET version = $2, status = 'published', playable = true, published_at = now(), updated_at = now()
     WHERE id = $1 RETURNING published_at`,
    [chapter.id, nextVersion],
  )
  await tx.query(
    `INSERT INTO publish_records (entity_type, entity_id, version, published_by, note)
     VALUES ('chapter', $1, $2, $3, $4)`,
    [chapter.code, nextVersion, actorUserId, note ?? null],
  )

  return {
    chapterId: chapter.code,
    version: nextVersion,
    nodeCount: nodes.length,
    publishedAt: toIso(updated.rows[0]?.published_at ?? null),
  }
}
