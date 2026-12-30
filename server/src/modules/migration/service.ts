import type { Database, Queryable } from '../../database/client'
import { forUser } from '../../database/repositories/userScope'
import type { UserScope } from '../../database/repositories/userScope'
import { STORY_SLUG } from '../../database/seedContent'
import { AppError } from '../../errors'
import { withIdempotency } from '../../middleware/idempotency'
import { canonicalJson, sanitizeText, sha256 } from '../../utils/crypto'
import { writeAuditLog } from '../admin/audit'
import { lockSlot, writeSlotVersion } from '../players/saveWriter'
import { persistSkillVariables } from '../skills/service'
import type { MigrationCommitInput, MigrationPayload, ScalarValue } from './schemas'

export interface RejectedItem {
  path: string
  reason: string
}

interface Position {
  chapterCode: string | null
  chapterVersion: number | null
  nodeCode: string | null
  chapterId: string | null
  nodeId: string | null
}

interface AnalyzedSave {
  slot: number
  name: string
  variables: Record<string, ScalarValue>
  clueIds: string[]
  position: Position
}

interface Analysis {
  fingerprint: string
  idempotencyKey: string
  clues: string[]
  variables: Record<string, ScalarValue>
  position: Position
  saves: AnalyzedSave[]
  /** 可迁移的技能：等级已按该技能最高等级封顶 */
  skills: { id: string; code: string; level: number }[]
  /** 可迁移的资源余额 */
  resources: { code: string; amount: number }[]
  rejected: RejectedItem[]
}

export interface MigrationPreview {
  fingerprint: string
  idempotencyKey: string
  accepted: {
    clues: string[]
    saves: number[]
    variables: string[]
    skills: string[]
    resources: string[]
    position: { chapterId: string | null; nodeId: string | null } | null
  }
  rejected: RejectedItem[]
  conflicts: Array<
    | { type: 'SAVE_SLOT'; slot: number; cloud: { name: string; updatedAt: string } }
    | { type: 'PROGRESS'; cloud: { chapterId: string | null; nodeId: string | null } }
  >
  canCommit: true
}

export interface MigrationResult {
  migrationId: string
  status: 'committed'
  replayed: boolean
  result: {
    cluesGranted: number
    savesWritten: number
    conflictsSkipped: number
    overwrittenSlots: number[]
    variablesWritten: number
    skillsGranted: number
    resourcesWritten: number
    positionWritten: boolean
    rejected: RejectedItem[]
  }
}

const EMPTY_POSITION: Position = {
  chapterCode: null,
  chapterVersion: null,
  nodeCode: null,
  chapterId: null,
  nodeId: null,
}

/** 迁移幂等键 = sha256(source_guest_id + '|' + fingerprint)；fingerprint = 规范化 JSON 的 sha256 */
export function migrationKeys(payload: MigrationPayload): { fingerprint: string; idempotencyKey: string } {
  const fingerprint = sha256(canonicalJson(payload))
  return { fingerprint, idempotencyKey: sha256(`${payload.sourceGuestId}|${fingerprint}`) }
}

async function analyze(tx: Queryable, payload: MigrationPayload): Promise<Analysis> {
  const { fingerprint, idempotencyKey } = migrationKeys(payload)
  const rejected: RejectedItem[] = []

  const clueRows = await tx.query<{ code: string }>(
    "SELECT code FROM story_clues WHERE status = 'published' AND deleted_at IS NULL",
  )
  const publishedClues = new Set(clueRows.rows.map((r) => r.code))

  const chapterRows = await tx.query<{ code: string; id: string; version: number }>(
    `SELECT c.code, c.id, c.version FROM story_chapters c
     JOIN stories s ON s.id = c.story_id AND s.slug = $1
     WHERE c.status = 'published' AND c.deleted_at IS NULL`,
    [STORY_SLUG],
  )
  const chapters = new Map(chapterRows.rows.map((r) => [r.code, r]))

  const resolvePosition = async (
    chapterCode: string | null,
    nodeCode: string | null,
    path: string,
  ): Promise<Position> => {
    if (chapterCode === null && nodeCode === null) return EMPTY_POSITION
    if (chapterCode === null) {
      rejected.push({ path: `${path}.nodeId`, reason: 'NODE_WITHOUT_CHAPTER' })
      return EMPTY_POSITION
    }
    const chapter = chapters.get(chapterCode)
    if (!chapter) {
      rejected.push({ path: `${path}.chapterId`, reason: 'UNKNOWN_CHAPTER' })
      return EMPTY_POSITION
    }
    if (nodeCode === null) {
      return { chapterCode, chapterVersion: chapter.version, nodeCode: null, chapterId: chapter.id, nodeId: null }
    }
    const nodeRows = await tx.query<{ id: string }>(
      'SELECT id FROM story_nodes WHERE chapter_id = $1 AND version = $2 AND code = $3',
      [chapter.id, chapter.version, nodeCode],
    )
    const node = nodeRows.rows[0]
    if (!node) {
      rejected.push({ path: `${path}.nodeId`, reason: 'UNKNOWN_NODE' })
      return EMPTY_POSITION
    }
    return { chapterCode, chapterVersion: chapter.version, nodeCode, chapterId: chapter.id, nodeId: node.id }
  }

  const filterClues = (ids: string[], path: string): string[] => {
    const out: string[] = []
    ids.forEach((id, index) => {
      if (!publishedClues.has(id)) {
        rejected.push({ path: `${path}[${index}]`, reason: 'UNKNOWN_CLUE' })
        return
      }
      if (!out.includes(id)) out.push(id)
    })
    return out
  }

  const clues = filterClues(payload.profile.collectedClueIds, 'profile.collectedClueIds')
  const position = await resolvePosition(
    payload.profile.currentChapterId,
    payload.profile.currentNodeId,
    'profile',
  )

  const saves: AnalyzedSave[] = []
  const seenSlots = new Set<number>()
  for (const [index, save] of payload.saves.entries()) {
    const path = `saves[${index}]`
    if (seenSlots.has(save.slot)) {
      rejected.push({ path: `${path}.slot`, reason: 'DUPLICATE_SLOT' })
      continue
    }
    seenSlots.add(save.slot)
    saves.push({
      slot: save.slot,
      name: sanitizeText(save.name, 20) || `存档 ${save.slot}`,
      variables: save.variables,
      clueIds: filterClues(save.collectedClueIds, `${path}.collectedClueIds`),
      position: await resolvePosition(save.chapterId, save.nodeId, path),
    })
  }

  // 固定按槽位升序处理：重定位结果不依赖调用方传入 saves 的顺序
  saves.sort((a, b) => a.slot - b.slot)

  // 技能：只接受已发布技能，等级按该技能最高等级封顶
  const skillRows = await tx.query<{ id: string; code: string; resource_code: string; max_level: number | null }>(
    `SELECT s.id, s.code, s.resource_code,
            (SELECT max(l.level) FROM story_skill_levels l WHERE l.skill_id = s.id) AS max_level
     FROM story_skills s
     JOIN stories st ON st.id = s.story_id AND st.slug = $1
     WHERE s.status = 'published' AND s.deleted_at IS NULL`,
    [STORY_SLUG],
  )
  const publishedSkills = new Map(skillRows.rows.map((r) => [r.code, r]))
  // 资源白名单：只有已发布技能实际消耗的资源才能迁入
  const knownResources = new Set(skillRows.rows.map((r) => r.resource_code))
  const skills: Analysis['skills'] = []
  payload.skills.forEach((item, index) => {
    const skill = publishedSkills.get(item.skillId)
    if (!skill) {
      rejected.push({ path: `skills[${index}].skillId`, reason: 'UNKNOWN_SKILL' })
      return
    }
    const level = Math.min(item.level, Math.max(1, skill.max_level ?? 1))
    if (!skills.some((s) => s.code === skill.code)) skills.push({ id: skill.id, code: skill.code, level })
  })

  const resources: Analysis['resources'] = []
  payload.resources.forEach((item, index) => {
    if (!knownResources.has(item.code)) {
      rejected.push({ path: `resources[${index}].code`, reason: 'UNKNOWN_RESOURCE' })
      return
    }
    if (!resources.some((r) => r.code === item.code)) resources.push({ code: item.code, amount: item.amount })
  })

  return {
    fingerprint,
    idempotencyKey,
    clues,
    variables: payload.profile.variables,
    position,
    saves,
    skills,
    resources,
    rejected,
  }
}

async function cloudState(
  scope: UserScope,
): Promise<{ slots: Map<number, { name: string; updatedAt: string }>; position: { chapterId: string | null; nodeId: string | null } }> {
  const slotRows = await scope.query<{ slot: number; name: string; updated_at: Date }>(
    'SELECT slot, name, updated_at FROM save_slots WHERE user_id = $1 ORDER BY slot',
  )
  const stateRows = await scope.query<{ chapter_code: string | null; node_code: string | null }>(
    `SELECT c.code AS chapter_code, n.code AS node_code
     FROM player_story_states st
     JOIN stories s ON s.id = st.story_id AND s.slug = $2
     LEFT JOIN story_chapters c ON c.id = st.current_chapter_id
     LEFT JOIN story_nodes n ON n.id = st.current_node_id
     WHERE st.user_id = $1`,
    [STORY_SLUG],
  )
  const state = stateRows.rows[0]
  return {
    slots: new Map(slotRows.rows.map((r) => [r.slot, { name: r.name, updatedAt: new Date(r.updated_at).toISOString() }])),
    position: { chapterId: state?.chapter_code ?? null, nodeId: state?.node_code ?? null },
  }
}

/** 预览：校验本地数据并列出可迁移项、无效项与冲突项；不写库 */
export async function previewMigration(
  db: Database,
  userId: string,
  payload: MigrationPayload,
): Promise<MigrationPreview> {
  const scope = forUser(db, userId)
  const analysis = await analyze(db, payload)
  const cloud = await cloudState(scope)

  const conflicts: MigrationPreview['conflicts'] = []
  for (const save of analysis.saves) {
    const existing = cloud.slots.get(save.slot)
    if (existing) conflicts.push({ type: 'SAVE_SLOT', slot: save.slot, cloud: existing })
  }
  const localPosition =
    analysis.position.chapterId || analysis.position.nodeId
      ? { chapterId: analysis.position.chapterCode, nodeId: analysis.position.nodeCode }
      : null
  if (localPosition && (cloud.position.chapterId || cloud.position.nodeId)) {
    conflicts.push({ type: 'PROGRESS', cloud: cloud.position })
  }

  return {
    fingerprint: analysis.fingerprint,
    idempotencyKey: analysis.idempotencyKey,
    accepted: {
      clues: analysis.clues,
      saves: analysis.saves.map((s) => s.slot),
      variables: Object.keys(analysis.variables),
      skills: analysis.skills.map((s) => s.code),
      resources: analysis.resources.map((r) => r.code),
      position: localPosition,
    },
    rejected: analysis.rejected,
    conflicts,
    canCommit: true,
  }
}

async function recordFailure(
  db: Database,
  userId: string,
  payload: MigrationPayload,
  idempotencyKey: string,
  error: unknown,
): Promise<void> {
  const code = error instanceof AppError ? error.code : 'INTERNAL'
  const message = error instanceof Error ? error.message : String(error)
  const { fingerprint } = migrationKeys(payload)
  await db.query(
    `INSERT INTO migration_records (user_id, source_guest_id, fingerprint, idempotency_key, status, error_code, error_message)
     VALUES ($1, $2, $3, $4, 'failed', $5, $6)
     ON CONFLICT (user_id, idempotency_key) DO UPDATE SET
       status = 'failed', error_code = EXCLUDED.error_code, error_message = EXCLUDED.error_message
     WHERE migration_records.user_id = EXCLUDED.user_id`,
    [userId, payload.sourceGuestId, fingerprint, idempotencyKey, code, message],
  )
}

/**
 * 提交迁移：单事务写入，默认不覆盖云端有效存档。
 * - 线索取并集；变量与当前位置仅在云端为空时写入；
 * - 槽位冲突默认跳过；覆盖必须显式 conflictPolicy='overwrite' 且该槽位选择 overwrite，并写审计。
 * 失败时整体回滚，另行记录 failed；本地数据不受影响，可重试。
 */
export async function commitMigration(
  db: Database,
  userId: string,
  requestKey: string,
  input: MigrationCommitInput,
): Promise<{ replay: boolean; value: MigrationResult }> {
  const { idempotencyKey } = migrationKeys(input.payload)
  if (idempotencyKey !== input.idempotencyKey) {
    throw new AppError('VALIDATION_FAILED', '迁移幂等键与本地数据不匹配，请重新预览')
  }

  try {
    return await withIdempotency(db, {
      userId,
      key: requestKey,
      endpoint: 'POST /api/game/me/migration/commit',
      request: input,
      handler: async (tx) => {
        const scope = forUser(tx, userId)
        const analysis = await analyze(tx, input.payload)

        const existingRows = await scope.query<{ id: string; result: MigrationResult['result'] }>(
          "SELECT id, result FROM migration_records WHERE user_id = $1 AND idempotency_key = $2 AND status = 'committed'",
          [idempotencyKey],
        )
        if (existingRows.rows[0]) {
          return {
            migrationId: existingRows.rows[0].id,
            status: 'committed' as const,
            replayed: true,
            result: existingRows.rows[0].result,
          }
        }

        // 与推进、存档串行
        await scope.query(
          `SELECT st.id FROM player_story_states st
           JOIN stories s ON s.id = st.story_id AND s.slug = $2
           WHERE st.user_id = $1
           FOR UPDATE OF st`,
          [STORY_SLUG],
        )

        // 本地数据变化后再次提交：旧记录标记 superseded
        await scope.query(
          `UPDATE migration_records SET status = 'superseded'
           WHERE user_id = $1 AND source_guest_id = $2 AND idempotency_key <> $3
             AND status IN ('previewed', 'committed')`,
          [input.payload.sourceGuestId, idempotencyKey],
        )

        const storyRows = await tx.query<{ id: string }>('SELECT id FROM stories WHERE slug = $1', [STORY_SLUG])
        const storyId = storyRows.rows[0].id

        const eventRows = await scope.query<{ id: string }>(
          `INSERT INTO player_event_records (user_id, idempotency_key, action_type, action_payload, result)
           VALUES ($1, $2, 'migration', $3, $4)
           RETURNING id`,
          [
            idempotencyKey,
            JSON.stringify({ sourceGuestId: input.payload.sourceGuestId, fingerprint: analysis.fingerprint }),
            JSON.stringify({}),
          ],
        )
        const eventId = eventRows.rows[0].id

        // 线索：并集，不回收
        let cluesGranted = 0
        for (const code of analysis.clues) {
          const granted = await scope.query<{ id: string }>(
            `INSERT INTO player_clues (user_id, clue_id, event_id)
             SELECT $1, c.id, $3 FROM story_clues c
             WHERE c.code = $2 AND c.status = 'published' AND c.deleted_at IS NULL
             ON CONFLICT (user_id, clue_id) DO NOTHING
             RETURNING id`,
            [code, eventId],
          )
          cluesGranted += granted.rows.length
        }

        // 变量：仅在云端没有任何变量时写入
        let variablesWritten = 0
        if (Object.keys(analysis.variables).length > 0) {
          const countRows = await scope.query<{ n: number }>(
            'SELECT count(*)::int AS n FROM player_variables WHERE user_id = $1',
          )
          if (countRows.rows[0].n === 0) {
            for (const [key, value] of Object.entries(analysis.variables)) {
              await scope.query(
                'INSERT INTO player_variables (user_id, key, value) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
                [key, JSON.stringify(value)],
              )
              variablesWritten += 1
            }
          }
        }

        // 技能：只升不降——云端等级更高时保留云端
        let skillsGranted = 0
        for (const skill of analysis.skills) {
          const ownedRows = await scope.query<{ level: number }>(
            'SELECT level FROM player_skills WHERE user_id = $1 AND skill_id = $2',
            [skill.id],
          )
          const owned = ownedRows.rows[0]
          if (!owned) {
            await scope.query('INSERT INTO player_skills (user_id, skill_id, level) VALUES ($1, $2, $3)', [
              skill.id,
              skill.level,
            ])
            skillsGranted += 1
          } else if (owned.level < skill.level) {
            await scope.query(
              'UPDATE player_skills SET level = $3, upgraded_at = now() WHERE user_id = $1 AND skill_id = $2',
              [skill.id, skill.level],
            )
            skillsGranted += 1
          }
        }

        // 资源：取较大值而不是累加，重复提交不会凭空多出余额
        let resourcesWritten = 0
        for (const resource of analysis.resources) {
          await scope.query(
            `INSERT INTO player_resources (user_id, code, amount, updated_at)
             VALUES ($1, $2, $3, now())
             ON CONFLICT (user_id, code) DO UPDATE SET
               amount = GREATEST(player_resources.amount, EXCLUDED.amount), updated_at = now()`,
            [resource.code, resource.amount],
          )
          resourcesWritten += 1
        }

        // 派生数值：按迁移后的技能等级重算，保证技能面板与剧情条件读到的是当前数值
        await persistSkillVariables(tx, userId)

        // 当前位置：仅在云端没有当前位置时写入
        let positionWritten = false
        const cloud = await cloudState(scope)
        if (
          (analysis.position.chapterId || analysis.position.nodeId) &&
          !cloud.position.chapterId &&
          !cloud.position.nodeId
        ) {
          await scope.query(
            `INSERT INTO player_story_states (user_id, story_id, current_chapter_id, current_chapter_version, current_node_id)
             VALUES ($1, $2, $3, $4, $5)
             ON CONFLICT (user_id, story_id) DO UPDATE SET
               current_chapter_id = EXCLUDED.current_chapter_id,
               current_chapter_version = EXCLUDED.current_chapter_version,
               current_node_id = EXCLUDED.current_node_id,
               updated_at = now()`,
            [storyId, analysis.position.chapterId, analysis.position.chapterVersion, analysis.position.nodeId],
          )
          if (analysis.position.chapterId && analysis.position.chapterVersion) {
            await scope.query(
              `INSERT INTO player_progress (user_id, chapter_id, chapter_version, status, last_node_id)
               VALUES ($1, $2, $3, 'in_progress', $4)
               ON CONFLICT (user_id, chapter_id, chapter_version) DO NOTHING`,
              [analysis.position.chapterId, analysis.position.chapterVersion, analysis.position.nodeId],
            )
          }
          positionWritten = true
        }

        // 存档：冲突默认不覆盖
        let savesWritten = 0
        let conflictsSkipped = 0
        const overwrittenSlots: number[] = []
        // 预占全部本地槽位：重定位只能选既非云端占用、也非其他本地存档槽位的空位，
        // 避免先处理的冲突存档抢占后续本地存档的原槽位并将其吞掉。
        const occupied = new Set<number>([...cloud.slots.keys(), ...analysis.saves.map((save) => save.slot)])

        for (const save of analysis.saves) {
          const existing = await lockSlot(scope, save.slot)
          let targetSlot = save.slot

          if (existing) {
            const selection = input.selections.find((s) => s.slot === save.slot)?.action ?? 'skip'
            if (selection === 'skip') {
              conflictsSkipped += 1
              continue
            }
            if (selection === 'overwrite') {
              if (input.conflictPolicy !== 'overwrite') {
                throw new AppError('VALIDATION_FAILED', '覆盖云端存档需要显式冲突策略 overwrite')
              }
              overwrittenSlots.push(save.slot)
            } else {
              const empty = [1, 2, 3].find((slot) => !occupied.has(slot))
              if (empty === undefined) {
                conflictsSkipped += 1
                continue
              }
              targetSlot = empty
            }
          }

          const targetExisting = targetSlot === save.slot ? existing : await lockSlot(scope, targetSlot)
          await writeSlotVersion(scope, targetExisting, {
            slot: targetSlot,
            name: save.name,
            origin: 'local_migration',
            chapterId: save.position.chapterId,
            chapterVersion: save.position.chapterVersion,
            nodeId: save.position.nodeId,
            variables: save.variables,
            clueIds: save.clueIds,
          })
          occupied.add(targetSlot)
          savesWritten += 1

          if (existing && targetSlot === save.slot) {
            await writeAuditLog(tx, {
              actorUserId: userId,
              action: 'migration_override',
              entityType: 'save_slot',
              entityId: String(save.slot),
              before: { name: existing.name },
              after: { name: save.name, sourceGuestId: input.payload.sourceGuestId },
            })
          }
        }

        await scope.query(
          `UPDATE player_profiles SET
             clues_collected = (SELECT count(*) FROM player_clues WHERE user_id = $1),
             endings_unlocked = (SELECT count(*) FROM player_endings WHERE user_id = $1),
             chapters_completed = (SELECT count(*) FROM player_chapter_records WHERE user_id = $1),
             updated_at = now()
           WHERE user_id = $1`,
        )

        const result: MigrationResult['result'] = {
          cluesGranted,
          savesWritten,
          conflictsSkipped,
          overwrittenSlots,
          variablesWritten,
          skillsGranted,
          resourcesWritten,
          positionWritten,
          rejected: analysis.rejected,
        }

        const recordRows = await scope.query<{ id: string }>(
          `INSERT INTO migration_records
             (user_id, source_guest_id, fingerprint, idempotency_key, status, payload_summary, result, committed_at)
           VALUES ($1, $2, $3, $4, 'committed', $5, $6, now())
           ON CONFLICT (user_id, idempotency_key) DO UPDATE SET
             status = 'committed', payload_summary = EXCLUDED.payload_summary, result = EXCLUDED.result,
             error_code = NULL, error_message = NULL, committed_at = now()
           WHERE migration_records.user_id = EXCLUDED.user_id
           RETURNING id`,
          [
            input.payload.sourceGuestId,
            analysis.fingerprint,
            idempotencyKey,
            JSON.stringify({
              clues: analysis.clues.length,
              saves: analysis.saves.length,
              rejected: analysis.rejected.length,
            }),
            JSON.stringify(result),
          ],
        )

        return { migrationId: recordRows.rows[0].id, status: 'committed' as const, replayed: false, result }
      },
    })
  } catch (err) {
    // 独立事务记录失败原因；玩家表没有任何写入，本地数据保持原样
    await recordFailure(db, userId, input.payload, idempotencyKey, err).catch(() => undefined)
    throw err
  }
}

export interface MigrationStatus {
  id: string
  status: string
  result: unknown
  error: { code: string | null; message: string | null } | null
  createdAt: string
  committedAt: string | null
}

export async function getMigration(db: Database, userId: string, id: string): Promise<MigrationStatus> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    throw new AppError('NOT_FOUND', '迁移记录不存在')
  }
  const scope = forUser(db, userId)
  const { rows } = await scope.query<{
    id: string
    status: string
    result: unknown
    error_code: string | null
    error_message: string | null
    created_at: Date
    committed_at: Date | null
  }>(
    `SELECT id, status, result, error_code, error_message, created_at, committed_at
     FROM migration_records WHERE user_id = $1 AND id = $2`,
    [id],
  )
  const row = rows[0]
  if (!row) throw new AppError('NOT_FOUND', '迁移记录不存在')
  return {
    id: row.id,
    status: row.status,
    result: row.result,
    error: row.error_code ? { code: row.error_code, message: row.error_message } : null,
    createdAt: new Date(row.created_at).toISOString(),
    committedAt: row.committed_at ? new Date(row.committed_at).toISOString() : null,
  }
}
