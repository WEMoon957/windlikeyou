import type { Queryable, TxHandle } from '../../database/client'
import { forUser } from '../../database/repositories/userScope'
import type { UserScope } from '../../database/repositories/userScope'
import { STORY_SLUG } from '../../database/seedContent'
import { AppError } from '../../errors'
import { withIdempotency } from '../../middleware/idempotency'
import type { Database } from '../../database/client'
import type { EndingSummary } from '../content/repository'
import { applyEffects, evaluateConditions, relationshipKey } from './engine'
import type { ConditionRow, EffectRow, EngineEvent, EngineState, Scalar } from './engine'
import { syncSkillVariables, unlockEligibleSkills } from '../skills/service'
import { assertChapterAccess } from '../commerce/service'

export interface AdvanceInput {
  chapterId: string
  chapterVersion: number
  nodeId: string
  action: { type: 'choice' | 'continue' | 'interact'; targetId?: string }
}

export interface ChoiceView {
  id: string
  kind: 'choice' | 'next' | 'interact'
  label: string
  available: boolean
  /** 目标节点 id（相邻场景预加载与调试用） */
  target: string
}

export interface NodeView {
  id: string
  type: string
  speaker: string | null
  /** 说话者显示名（姓名牌用） */
  speakerName: string | null
  sceneId: string | null
  text: string
  /** 是否为章节入口节点 */
  entry: boolean
  /** 正史节点 / 游戏原创分支 */
  origin: string
  /** 节点视觉表现：只含 assetId，由资产注册表解析成图片 */
  visual?: unknown
  /** 结局节点自身解锁的结局 id；续玩直接落在结局节点时，前端据此还原结局卡片 */
  endingId?: string
  choices: ChoiceView[]
}

export interface PlayerStats {
  cluesCollected: number
  endingsUnlocked: number
  chaptersCompleted: number
}

export interface AdvanceResult {
  eventId: string
  idempotent: boolean
  node: NodeView
  state: {
    chapterId: string
    chapterVersion: number
    nodeId: string
    variables: Record<string, Scalar>
    stats: PlayerStats
  }
  events: EngineEvent[]
  chapterCompleted: boolean
  ending: EndingSummary | null
}

const ACTION_TO_CHOICE_KIND: Record<AdvanceInput['action']['type'], 'choice' | 'next' | 'interact'> = {
  choice: 'choice',
  continue: 'next',
  interact: 'interact',
}

interface NodeRow {
  id: string
  code: string
  chapter_id: string
  version: number
  type: string
  text: string
  is_entry: boolean
  origin: string
  status: string
  visual: unknown
  speaker_code: string | null
  speaker_name: string | null
  scene_code: string | null
}

interface ChoiceRow {
  id: string
  kind: 'choice' | 'next' | 'interact'
  code: string
  label: string
  target_node_id: string
  target_code: string
}

interface OwnedConditionRow extends ConditionRow {
  owner_type: 'node' | 'choice'
  owner_id: string
}

const NODE_SELECT = `
  SELECT n.id, n.code, n.chapter_id, n.version, n.type, n.text, n.is_entry, n.origin, n.status, n.visual,
         ch.code AS speaker_code, ch.name AS speaker_name, sc.code AS scene_code
  FROM story_nodes n
  LEFT JOIN story_characters ch ON ch.id = n.speaker_character_id
  LEFT JOIN story_scenes sc ON sc.id = n.scene_id`

const CHOICE_SELECT = `
  SELECT c.id, c.kind, c.code, c.label, c.target_node_id, t.code AS target_code
  FROM story_choices c
  JOIN story_nodes t ON t.id = c.target_node_id`

/** 章节解锁条件（story_conditions.owner_type = 'chapter'） */
async function loadChapterConditions(tx: Queryable, chapterId: string): Promise<ConditionRow[]> {
  const { rows } = await tx.query<ConditionRow>(
    `SELECT kind, subject, operator, value FROM story_conditions
     WHERE owner_type = 'chapter' AND owner_id = $1 ORDER BY sort_order`,
    [chapterId],
  )
  return rows
}

/** 读取玩家当前状态，作为条件求值与效果应用的唯一依据 */
export async function loadEngineState(scope: UserScope, tx: Queryable, storyId: string): Promise<EngineState> {
  const variables: Record<string, Scalar> = {}
  const varRows = await scope.query<{ key: string; value: Scalar }>(
    'SELECT key, value FROM player_variables WHERE user_id = $1',
  )
  for (const row of varRows.rows) variables[row.key] = row.value

  const clueRows = await scope.query<{ code: string }>(
    `SELECT c.code FROM player_clues pc
     JOIN story_clues c ON c.id = pc.clue_id
     WHERE pc.user_id = $1`,
  )
  const relationshipRows = await scope.query<{ code: string; kind: string; value: number }>(
    `SELECT ch.code, r.kind, r.value FROM player_relationships r
     JOIN story_characters ch ON ch.id = r.character_id
     WHERE r.user_id = $1`,
  )
  const chapterRows = await scope.query<{ code: string }>(
    `SELECT c.code FROM player_chapter_records r
     JOIN story_chapters c ON c.id = r.chapter_id
     WHERE r.user_id = $1`,
  )
  const endingRows = await scope.query<{ code: string }>(
    `SELECT e.code FROM player_endings pe
     JOIN story_endings e ON e.id = pe.ending_id
     WHERE pe.user_id = $1`,
  )
  const skillRows = await scope.query<{ code: string }>(
    `SELECT s.code FROM player_skills ps
     JOIN story_skills s ON s.id = ps.skill_id
     WHERE ps.user_id = $1`,
  )
  const resourceRows = await scope.query<{ code: string; amount: number }>(
    'SELECT code, amount FROM player_resources WHERE user_id = $1',
  )
  const boundRows = await tx.query<{
    code: string
    kind: string
    min_value: number
    max_value: number
    initial_value: number
  }>(
    `SELECT ch.code, rel.kind, rel.min_value, rel.max_value, rel.initial_value
     FROM story_character_relations rel
     JOIN story_characters ch ON ch.id = rel.from_character_id
     WHERE rel.story_id = $1 AND rel.status = 'published'`,
    [storyId],
  )

  return {
    variables,
    clues: new Set(clueRows.rows.map((r) => r.code)),
    relationships: new Map(relationshipRows.rows.map((r) => [relationshipKey(r.code, r.kind), r.value])),
    completedChapters: new Set(chapterRows.rows.map((r) => r.code)),
    endings: new Set(endingRows.rows.map((r) => r.code)),
    skills: new Set(skillRows.rows.map((r) => r.code)),
    resources: new Map(resourceRows.rows.map((r) => [r.code, r.amount])),
    relationshipBounds: new Map(
      boundRows.rows.map((r) => [
        relationshipKey(r.code, r.kind),
        { min: r.min_value, max: r.max_value, initial: r.initial_value },
      ]),
    ),
  }
}

/** 节点视图：附带每个出口当前是否可用（服务端求值，前端只展示） */
async function loadNodeView(tx: Queryable, nodeId: string, state: EngineState): Promise<NodeView> {
  const nodeRows = await tx.query<NodeRow>(`${NODE_SELECT} WHERE n.id = $1`, [nodeId])
  const node = nodeRows.rows[0]
  if (!node) throw new Error('内容配置错误：节点不存在')

  const visual =
    node.visual && typeof node.visual === 'object' && Object.keys(node.visual as object).length > 0
      ? node.visual
      : undefined
  // 结局节点自带它解锁的结局 id：推进时由 ending 事件给出，续玩时前端据此还原结局卡片
  let endingId: string | undefined
  if (node.type === 'ending' || node.type === 'chapter_end') {
    const endingRows = await tx.query<{ subject: string }>(
      `SELECT subject FROM story_effects
       WHERE owner_type = 'node' AND owner_id = $1 AND kind = 'unlock_ending'
       ORDER BY sort_order LIMIT 1`,
      [nodeId],
    )
    endingId = endingRows.rows[0]?.subject
  }

  const base = {
    id: node.code,
    type: node.type,
    speaker: node.speaker_code,
    speakerName: node.speaker_name,
    sceneId: node.scene_code,
    text: node.text,
    entry: node.is_entry,
    origin: node.origin,
    ...(visual ? { visual } : {}),
    ...(endingId ? { endingId } : {}),
  }

  const choiceRows = await tx.query<ChoiceRow>(`${CHOICE_SELECT} WHERE c.node_id = $1 ORDER BY c.sort_order, c.code`, [
    nodeId,
  ])
  const choices = choiceRows.rows
  if (choices.length === 0) {
    return { ...base, choices: [] }
  }

  const conditionRows = await tx.query<OwnedConditionRow>(
    `SELECT owner_type, owner_id, kind, subject, operator, value
     FROM story_conditions
     WHERE (owner_type = 'choice' AND owner_id = ANY($1::uuid[]))
        OR (owner_type = 'node' AND owner_id = ANY($2::uuid[]))
     ORDER BY sort_order`,
    [choices.map((c) => c.id), choices.map((c) => c.target_node_id)],
  )
  const byOwner = new Map<string, ConditionRow[]>()
  for (const row of conditionRows.rows) {
    const key = `${row.owner_type}:${row.owner_id}`
    const list = byOwner.get(key) ?? []
    list.push({ kind: row.kind, subject: row.subject, operator: row.operator, value: row.value })
    byOwner.set(key, list)
  }

  return {
    ...base,
    choices: choices.map((c) => ({
      id: c.code,
      kind: c.kind,
      label: c.label,
      target: c.target_code,
      available:
        evaluateConditions(byOwner.get(`choice:${c.id}`) ?? [], state) &&
        evaluateConditions(byOwner.get(`node:${c.target_node_id}`) ?? [], state),
    })),
  }
}

/** 付费章节门禁等外部开关：由路由从配置注入，服务层不直接读环境变量 */
export interface AdvanceOptions {
  /** 沙盒模式：未发布商品也参与门禁判定 */
  sandbox?: boolean
}

async function runAdvance(
  tx: TxHandle,
  userId: string,
  idempotencyKey: string,
  input: AdvanceInput,
  options: AdvanceOptions = {},
): Promise<AdvanceResult> {
  const scope = forUser(tx, userId)

  const storyRows = await tx.query<{ id: string }>("SELECT id FROM stories WHERE slug = $1 AND status = 'published'", [
    STORY_SLUG,
  ])
  const story = storyRows.rows[0]
  if (!story) throw new AppError('CONTENT_NOT_PUBLISHED', '故事尚未发布')

  // 串行化：同一玩家的推进与存档都先锁状态行
  const stateRows = await scope.query<{
    current_chapter_id: string | null
    current_chapter_version: number | null
    current_node_id: string | null
  }>(
    `SELECT st.current_chapter_id, st.current_chapter_version, st.current_node_id
     FROM player_story_states st
     JOIN stories s ON s.id = st.story_id AND s.slug = $2
     WHERE st.user_id = $1
     FOR UPDATE OF st`,
    [STORY_SLUG],
  )
  const playerState = stateRows.rows[0]

  // 1. 章节与版本必须是当前发布版本
  const chapterRows = await tx.query<{ id: string; version: number; status: string; playable: boolean }>(
    `SELECT id, version, status, playable FROM story_chapters
     WHERE story_id = $1 AND code = $2 AND deleted_at IS NULL`,
    [story.id, input.chapterId],
  )
  const chapter = chapterRows.rows[0]
  if (!chapter || chapter.status !== 'published' || !chapter.playable) {
    throw new AppError('CONTENT_NOT_PUBLISHED', '章节不存在或暂无可玩内容')
  }
  if (chapter.version !== input.chapterVersion) {
    throw new AppError('STALE_CONTENT_VERSION', '章节内容已更新，请刷新后继续', {
      currentVersion: chapter.version,
    })
  }

  // 1.5 章节解锁条件（story_conditions.owner_type='chapter'）不满足时拒绝进入
  const engineState = await loadEngineState(scope, tx, story.id)
  if (!evaluateConditions(await loadChapterConditions(tx, chapter.id), engineState)) {
    throw new AppError('CHAPTER_LOCKED', '章节尚未解锁', { chapterId: input.chapterId })
  }

  // 1.6 付费章节门禁：存在已发布章节商品且玩家未解锁（单章权益或有效会员）时拒绝推进
  await assertChapterAccess(tx, userId, input.chapterId, options.sandbox === true)

  // 2. 节点必须属于该章节该版本
  const nodeRows = await tx.query<NodeRow>(`${NODE_SELECT} WHERE n.chapter_id = $1 AND n.version = $2 AND n.code = $3`, [
    chapter.id,
    chapter.version,
    input.nodeId,
  ])
  const node = nodeRows.rows[0]
  if (!node) throw new AppError('NODE_NOT_REACHABLE', '节点不属于该章节版本')

  // 3. 可达性：只能对当前节点执行动作，或从尚未进行中的章节入口开始
  const isCurrent = !!playerState && playerState.current_node_id === node.id && playerState.current_chapter_id === chapter.id
  if (!isCurrent) {
    if (!node.is_entry) throw new AppError('NODE_NOT_REACHABLE', '无法从当前位置到达该节点')
    // 仅当玩家当前位置确实停留在本章时才禁止从入口重新开始。
    // 若玩家已切到其他章节（或读档清空了当前位置），旧章节遗留的 in_progress 记录不应把它永久锁死。
    const currentInThisChapter = !!playerState && playerState.current_chapter_id === chapter.id
    if (currentInThisChapter) {
      const inProgress = await scope.query(
        `SELECT 1 FROM player_progress
         WHERE user_id = $1 AND chapter_id = $2 AND chapter_version = $3 AND status = 'in_progress'`,
        [chapter.id, chapter.version],
      )
      if (inProgress.rows.length > 0) {
        throw new AppError('NODE_NOT_REACHABLE', '章节进行中，不能从入口重新开始')
      }
    }
  }

  // 4. 动作必须属于该节点
  const choiceKind = ACTION_TO_CHOICE_KIND[input.action.type]
  const choiceRows = await tx.query<ChoiceRow>(
    `${CHOICE_SELECT}
     WHERE c.node_id = $1 AND c.kind = $2 AND ($3::text IS NULL OR c.code = $3)
     ORDER BY c.sort_order, c.code`,
    [node.id, choiceKind, input.action.targetId ?? null],
  )
  const choice = choiceRows.rows[0]
  if (!choice || (choiceRows.rows.length > 1 && !input.action.targetId)) {
    throw new AppError('INVALID_ACTION', '动作不属于该节点')
  }

  const targetRows = await tx.query<NodeRow>(`${NODE_SELECT} WHERE n.id = $1`, [choice.target_node_id])
  const target = targetRows.rows[0]
  if (!target || target.chapter_id !== chapter.id || target.version !== chapter.version) {
    throw new Error('内容配置错误：选项指向了其他章节版本的节点')
  }
  // 未过审 / 未发布的节点不可推进
  if (target.status !== 'approved' && target.status !== 'published') {
    throw new AppError('NODE_NOT_REACHABLE', '目标节点尚未发布')
  }

  // 5. 条件与效果全部在服务端求值
  const conditionRows = await tx.query<ConditionRow>(
    `SELECT kind, subject, operator, value FROM story_conditions
     WHERE (owner_type = 'choice' AND owner_id = $1) OR (owner_type = 'node' AND owner_id = $2)
     ORDER BY sort_order`,
    [choice.id, target.id],
  )
  if (!evaluateConditions(conditionRows.rows, engineState)) {
    throw new AppError('CONDITION_NOT_MET', '当前条件不满足，无法执行该动作')
  }

  const effectRows = await tx.query<EffectRow>(
    `SELECT kind, subject, value FROM story_effects
     WHERE (owner_type = 'choice' AND owner_id = $1) OR (owner_type = 'node' AND owner_id = $2)
     ORDER BY CASE owner_type WHEN 'choice' THEN 0 ELSE 1 END, sort_order`,
    [choice.id, target.id],
  )
  const variablesBefore = { ...engineState.variables }
  const events = applyEffects(effectRows.rows, engineState, { chapterCode: input.chapterId })
  // 条件解锁：技能解锁条件与剧情条件同一套求值，推进剧情后自动解锁
  const unlockedByCondition = await unlockEligibleSkills(tx, userId, engineState)
  for (const skillId of unlockedByCondition) events.push({ type: 'skill_unlocked', skillId })
  const chapterCompleted = events.some((e) => e.type === 'chapter_completed')

  // 6. 单事务写入：事件流水 → 线索 → 关系 → 结局 → 章节 → 技能 → 资源 → 变量 → 位置 → 统计
  const eventRows = await scope.query<{ id: string }>(
    `INSERT INTO player_event_records
       (user_id, idempotency_key, action_type, chapter_id, chapter_version, node_id, action_payload, result)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     RETURNING id`,
    [
      idempotencyKey,
      input.action.type,
      chapter.id,
      chapter.version,
      node.id,
      JSON.stringify(input),
      JSON.stringify({ events, nodeId: target.code }),
    ],
  )
  const eventId = eventRows.rows[0].id

  let ending: EndingSummary | null = null
  for (const event of events) {
    if (event.type === 'clue_granted') {
      const granted = await scope.query<{ id: string }>(
        `INSERT INTO player_clues (user_id, clue_id, chapter_id, chapter_version, source_node_id, event_id)
         SELECT $1, c.id, $3, $4, $5, $6 FROM story_clues c
         WHERE c.code = $2 AND c.status = 'published' AND c.deleted_at IS NULL
         ON CONFLICT (user_id, clue_id) DO NOTHING
         RETURNING id`,
        [event.clueId, chapter.id, chapter.version, target.id, eventId],
      )
      if (granted.rows.length === 0) {
        // 线索不存在（配置错误）或已被并发收录；后者由唯一约束兜底，不重复发放
        const exists = await tx.query('SELECT 1 FROM story_clues WHERE code = $1', [event.clueId])
        if (exists.rows.length === 0) throw new Error(`内容配置错误：发放了不存在的线索 ${event.clueId}`)
      }
    } else if (event.type === 'relationship_changed') {
      const updated = await scope.query<{ id: string }>(
        `INSERT INTO player_relationships (user_id, character_id, kind, value, updated_at)
         SELECT $1, ch.id, $3, $4, now() FROM story_characters ch WHERE ch.code = $2
         ON CONFLICT (user_id, character_id, kind) DO UPDATE SET value = EXCLUDED.value, updated_at = now()
         RETURNING id`,
        [event.characterId, event.kind, event.value],
      )
      if (updated.rows.length === 0) {
        throw new Error(`内容配置错误：关系指向了不存在的人物 ${event.characterId}`)
      }
    } else if (event.type === 'ending_unlocked') {
      const unlocked = await scope.query<{ id: string }>(
        `INSERT INTO player_endings (user_id, ending_id, chapter_version, event_id)
         SELECT $1, e.id, $3, $4 FROM story_endings e
         WHERE e.code = $2 AND e.status = 'published' AND e.deleted_at IS NULL
         ON CONFLICT (user_id, ending_id) DO NOTHING
         RETURNING id`,
        [event.endingId, chapter.version, eventId],
      )
      if (unlocked.rows.length === 0) {
        const exists = await tx.query('SELECT 1 FROM story_endings WHERE code = $1', [event.endingId])
        if (exists.rows.length === 0) throw new Error(`内容配置错误：解锁了不存在的结局 ${event.endingId}`)
      }
      const summary = await tx.query<{ code: string; title: string; kind: string; description: string; status: string }>(
        'SELECT code, title, kind, description, status FROM story_endings WHERE code = $1',
        [event.endingId],
      )
      if (summary.rows[0]) {
        const s = summary.rows[0]
        ending = { id: s.code, title: s.title, kind: s.kind, description: s.description, status: s.status }
      }
    } else if (event.type === 'chapter_completed') {
      await scope.query(
        `INSERT INTO player_chapter_records (user_id, chapter_id, chapter_version, event_id)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (user_id, chapter_id, chapter_version) DO NOTHING`,
        [chapter.id, chapter.version, eventId],
      )
    } else if (event.type === 'skill_unlocked') {
      const unlocked = await scope.query<{ id: string }>(
        `INSERT INTO player_skills (user_id, skill_id)
         SELECT $1, s.id FROM story_skills s
         WHERE s.code = $2 AND s.status = 'published' AND s.deleted_at IS NULL
         ON CONFLICT (user_id, skill_id) DO NOTHING
         RETURNING id`,
        [event.skillId],
      )
      if (unlocked.rows.length === 0) {
        // 技能不存在（配置错误）或已被并发解锁；后者由唯一约束兜底，不重复发放
        const exists = await tx.query('SELECT 1 FROM story_skills WHERE code = $1', [event.skillId])
        if (exists.rows.length === 0) throw new Error(`内容配置错误：解锁了不存在的技能 ${event.skillId}`)
      }
    } else if (event.type === 'resource_granted') {
      await scope.query(
        `INSERT INTO player_resources (user_id, code, amount, updated_at)
         VALUES ($1, $2, $3, now())
         ON CONFLICT (user_id, code) DO UPDATE SET
           amount = player_resources.amount + EXCLUDED.amount, updated_at = now()`,
        [event.code, event.amount],
      )
    }
  }

  // 派生数值：技能有效数值写回玩家变量，必须在技能行落库之后执行
  await syncSkillVariables(tx, userId, engineState)

  for (const [key, value] of Object.entries(engineState.variables)) {
    if (variablesBefore[key] === value) continue
    await scope.query(
      `INSERT INTO player_variables (user_id, key, value, updated_at)
       VALUES ($1, $2, $3, now())
       ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
      [key, JSON.stringify(value)],
    )
  }

  await scope.query(
    `INSERT INTO player_story_states (user_id, story_id, current_chapter_id, current_chapter_version, current_node_id)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, story_id) DO UPDATE SET
       current_chapter_id = EXCLUDED.current_chapter_id,
       current_chapter_version = EXCLUDED.current_chapter_version,
       current_node_id = EXCLUDED.current_node_id,
       updated_at = now()`,
    [story.id, chapter.id, chapter.version, target.id],
  )

  await scope.query(
    chapterCompleted
      ? `INSERT INTO player_progress (user_id, chapter_id, chapter_version, status, last_node_id, completed_at)
         VALUES ($1, $2, $3, 'completed', $4, now())
         ON CONFLICT (user_id, chapter_id, chapter_version) DO UPDATE SET
           status = 'completed', last_node_id = EXCLUDED.last_node_id,
           completed_at = coalesce(player_progress.completed_at, now())`
      : `INSERT INTO player_progress (user_id, chapter_id, chapter_version, status, last_node_id)
         VALUES ($1, $2, $3, 'in_progress', $4)
         ON CONFLICT (user_id, chapter_id, chapter_version) DO UPDATE SET
           last_node_id = EXCLUDED.last_node_id`,
    [chapter.id, chapter.version, target.id],
  )

  const profileRows = await scope.query<{
    clues_collected: number
    endings_unlocked: number
    chapters_completed: number
  }>(
    `UPDATE player_profiles SET
       clues_collected = (SELECT count(*) FROM player_clues WHERE user_id = $1),
       endings_unlocked = (SELECT count(*) FROM player_endings WHERE user_id = $1),
       chapters_completed = (SELECT count(*) FROM player_chapter_records WHERE user_id = $1),
       updated_at = now()
     WHERE user_id = $1
     RETURNING clues_collected, endings_unlocked, chapters_completed`,
  )
  const stats = profileRows.rows[0]

  return {
    eventId,
    idempotent: false,
    node: await loadNodeView(tx, target.id, engineState),
    state: {
      chapterId: input.chapterId,
      chapterVersion: chapter.version,
      nodeId: target.code,
      variables: { ...engineState.variables },
      stats: {
        cluesCollected: stats?.clues_collected ?? 0,
        endingsUnlocked: stats?.endings_unlocked ?? 0,
        chaptersCompleted: stats?.chapters_completed ?? 0,
      },
    },
    events,
    chapterCompleted,
    ending,
  }
}

/** 会话推进：幂等键 + 服务端状态机校验 + 单事务写入 */
export async function advance(
  db: Database,
  userId: string,
  idempotencyKey: string,
  input: AdvanceInput,
  options: AdvanceOptions = {},
): Promise<{ replay: boolean; value: AdvanceResult }> {
  const { replay, value } = await withIdempotency(db, {
    userId,
    key: idempotencyKey,
    endpoint: 'POST /api/game/me/advance',
    request: input,
    handler: (tx) => runAdvance(tx, userId, idempotencyKey, input, options),
  })
  return { replay, value: replay ? { ...value, idempotent: true } : value }
}

/** 章节节点列表（已发布版本）：供 Phase 3 剧情界面读取 */
export async function listNodes(
  db: Database,
  userId: string,
  chapterCode: string,
  options: AdvanceOptions = {},
): Promise<{ chapterId: string; version: number; nodes: NodeView[] }> {
  return db.withTransaction(async (tx) => {
    const scope = forUser(tx, userId)
    const storyRows = await tx.query<{ id: string }>("SELECT id FROM stories WHERE slug = $1 AND status = 'published'", [
      STORY_SLUG,
    ])
    const story = storyRows.rows[0]
    if (!story) throw new AppError('CONTENT_NOT_PUBLISHED', '故事尚未发布')

    const chapterRows = await tx.query<{ id: string; version: number; status: string; playable: boolean }>(
      `SELECT id, version, status, playable FROM story_chapters
       WHERE story_id = $1 AND code = $2 AND deleted_at IS NULL`,
      [story.id, chapterCode],
    )
    const chapter = chapterRows.rows[0]
    if (!chapter || chapter.status !== 'published' || !chapter.playable) {
      throw new AppError('CONTENT_NOT_PUBLISHED', '章节不存在或暂无可玩内容')
    }

    const nodeRows = await tx.query<{ id: string }>(
      `SELECT id FROM story_nodes
       WHERE chapter_id = $1 AND version = $2 AND status IN ('approved', 'published')
       ORDER BY sort_order, code`,
      [chapter.id, chapter.version],
    )
    const state = await loadEngineState(scope, tx, story.id)
    if (!evaluateConditions(await loadChapterConditions(tx, chapter.id), state)) {
      throw new AppError('CHAPTER_LOCKED', '章节尚未解锁', { chapterId: chapterCode })
    }
    // 与推进同一套付费门禁：读不到节点，就不可能绕过付费墙
    await assertChapterAccess(tx, userId, chapterCode, options.sandbox === true)
    const nodes: NodeView[] = []
    for (const row of nodeRows.rows) nodes.push(await loadNodeView(tx, row.id, state))

    return { chapterId: chapterCode, version: chapter.version, nodes }
  })
}
