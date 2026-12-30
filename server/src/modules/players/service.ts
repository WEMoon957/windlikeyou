import type { Database, Queryable, TxHandle } from '../../database/client'
import { forUser } from '../../database/repositories/userScope'
import { STORY_SLUG } from '../../database/seedContent'
import { AppError } from '../../errors'
import { withIdempotency } from '../../middleware/idempotency'
import type { SessionMeta } from '../../middleware/session'
import type { AuthContext } from '../../types'
import { sanitizeText, verifyPassword } from '../../utils/crypto'
import { createGuest } from '../auth/service'
import type { AuthDeps, AuthResult } from '../auth/service'
import type { Scalar } from '../advance/engine'
import { persistSkillVariables } from '../skills/service'
import { lockSlot, writeSlotVersion } from './saveWriter'

export interface PlayerProfile {
  guestId: string
  currentChapterId: string | null
  currentNodeId: string | null
  variables: Record<string, Scalar>
  collectedClueIds: string[]
  stats: { cluesCollected: number; endingsUnlocked: number; chaptersCompleted: number }
  updatedAt: string
}

export interface SaveSlot {
  slot: number
  name: string
  chapterId: string | null
  chapterVersion: number | null
  nodeId: string | null
  variables: Record<string, Scalar>
  collectedClueIds: string[]
  createdAt: string
  updatedAt: string
}

export interface RelationshipState {
  characterId: string
  kind: string
  value: number
}

export interface LoadSaveResult {
  save: SaveSlot
  /** 存档绑定的章节版本与当前发布版本不同（节点仍存在） */
  contentUpdated: boolean
  /** 存档中已下架或不存在而被跳过的线索数 */
  cluesSkipped: number
}

export type PlayersDeps = AuthDeps

interface SaveRow {
  slot: number
  name: string
  created_at: Date
  updated_at: Date
  chapter_id: string | null
  chapter_version: number | null
  node_id: string | null
  variables: Record<string, Scalar>
  clue_ids: string[]
  chapter_code: string | null
  node_code: string | null
}

const SAVE_SELECT = `
  SELECT s.slot, s.name, s.created_at, s.updated_at,
         v.chapter_id, v.chapter_version, v.node_id, v.variables, v.clue_ids,
         c.code AS chapter_code, n.code AS node_code
  FROM save_slots s
  JOIN save_versions v ON v.id = s.current_version_id
  LEFT JOIN story_chapters c ON c.id = v.chapter_id
  LEFT JOIN story_nodes n ON n.id = v.node_id`

const toSaveSlot = (row: SaveRow): SaveSlot => ({
  slot: row.slot,
  name: row.name,
  chapterId: row.chapter_code,
  chapterVersion: row.chapter_version,
  nodeId: row.node_code,
  variables: row.variables,
  collectedClueIds: row.clue_ids,
  createdAt: new Date(row.created_at).toISOString(),
  updatedAt: new Date(row.updated_at).toISOString(),
})

/** 重新统计档案计数：只以数据库中的发放记录为准 */
async function recountProfile(scope: ReturnType<typeof forUser>): Promise<void> {
  await scope.query(
    `UPDATE player_profiles SET
       clues_collected = (SELECT count(*) FROM player_clues WHERE user_id = $1),
       endings_unlocked = (SELECT count(*) FROM player_endings WHERE user_id = $1),
       chapters_completed = (SELECT count(*) FROM player_chapter_records WHERE user_id = $1),
       updated_at = now()
     WHERE user_id = $1`,
  )
}

export async function getProfile(tx: Queryable, userId: string): Promise<PlayerProfile> {
  const scope = forUser(tx, userId)
  await scope.query('INSERT INTO player_profiles (user_id) VALUES ($1) ON CONFLICT DO NOTHING')

  const profileRows = await scope.query<{
    clues_collected: number
    endings_unlocked: number
    chapters_completed: number
    updated_at: Date
  }>(
    `SELECT clues_collected, endings_unlocked, chapters_completed, updated_at
     FROM player_profiles WHERE user_id = $1`,
  )
  const profile = profileRows.rows[0]

  const stateRows = await scope.query<{ chapter_code: string | null; node_code: string | null; updated_at: Date }>(
    `SELECT c.code AS chapter_code, n.code AS node_code, st.updated_at
     FROM player_story_states st
     JOIN stories s ON s.id = st.story_id AND s.slug = $2
     LEFT JOIN story_chapters c ON c.id = st.current_chapter_id
     LEFT JOIN story_nodes n ON n.id = st.current_node_id
     WHERE st.user_id = $1`,
    [STORY_SLUG],
  )
  const state = stateRows.rows[0]

  const clueRows = await scope.query<{ code: string }>(
    `SELECT c.code FROM player_clues pc
     JOIN story_clues c ON c.id = pc.clue_id
     WHERE pc.user_id = $1
     ORDER BY pc.granted_at, c.code`,
  )
  const variableRows = await scope.query<{ key: string; value: Scalar }>(
    'SELECT key, value FROM player_variables WHERE user_id = $1',
  )

  const updatedAt = state ? Math.max(new Date(profile.updated_at).getTime(), new Date(state.updated_at).getTime()) : new Date(profile.updated_at).getTime()

  return {
    guestId: userId,
    currentChapterId: state?.chapter_code ?? null,
    currentNodeId: state?.node_code ?? null,
    variables: Object.fromEntries(variableRows.rows.map((r) => [r.key, r.value])),
    collectedClueIds: clueRows.rows.map((r) => r.code),
    stats: {
      cluesCollected: profile.clues_collected,
      endingsUnlocked: profile.endings_unlocked,
      chaptersCompleted: profile.chapters_completed,
    },
    updatedAt: new Date(updatedAt).toISOString(),
  }
}

export async function listMyClues(tx: Queryable, userId: string): Promise<string[]> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<{ code: string }>(
    `SELECT c.code FROM player_clues pc
     JOIN story_clues c ON c.id = pc.clue_id
     WHERE pc.user_id = $1
     ORDER BY pc.granted_at, c.code`,
  )
  return rows.map((r) => r.code)
}

/** 玩家已解锁的结局 id（只读）：供前端区分已解锁与未解锁的结局 */
export async function listMyEndings(tx: Queryable, userId: string): Promise<string[]> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<{ code: string }>(
    `SELECT e.code FROM player_endings pe
     JOIN story_endings e ON e.id = pe.ending_id
     WHERE pe.user_id = $1
     ORDER BY e.sort_order, e.code`,
  )
  return rows.map((r) => r.code)
}

export async function listRelationships(tx: Queryable, userId: string): Promise<RelationshipState[]> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<{ code: string; kind: string; value: number }>(
    `SELECT ch.code, r.kind, r.value FROM player_relationships r
     JOIN story_characters ch ON ch.id = r.character_id
     WHERE r.user_id = $1
     ORDER BY ch.code, r.kind`,
  )
  return rows.map((r) => ({ characterId: r.code, kind: r.kind, value: r.value }))
}

export async function listSaves(tx: Queryable, userId: string): Promise<SaveSlot[]> {
  const scope = forUser(tx, userId)
  const { rows } = await scope.query<SaveRow>(`${SAVE_SELECT} WHERE s.user_id = $1 ORDER BY s.slot`)
  return rows.map(toSaveSlot)
}

/** 写入存档：版本化追加；覆盖已有槽位必须显式 overwrite */
export async function writeSave(
  db: Database,
  userId: string,
  idempotencyKey: string,
  input: { slot: number; name?: string; overwrite?: boolean },
): Promise<{ replay: boolean; value: SaveSlot }> {
  return withIdempotency(db, {
    userId,
    key: idempotencyKey,
    endpoint: `PUT /api/game/me/saves/${input.slot}`,
    request: input,
    handler: async (tx) => {
      const scope = forUser(tx, userId)

      // 与推进串行：先锁玩家状态行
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
      const state = stateRows.rows[0]

      // 存档必须绑定当前发布版本（AC-10）
      if (state?.current_chapter_id) {
        const chapterRows = await tx.query<{ version: number; status: string }>(
          'SELECT version, status FROM story_chapters WHERE id = $1 AND deleted_at IS NULL',
          [state.current_chapter_id],
        )
        const chapter = chapterRows.rows[0]
        if (!chapter || chapter.status !== 'published') {
          throw new AppError('CONTENT_NOT_PUBLISHED', '当前章节已下架，无法存档')
        }
        if (chapter.version !== state.current_chapter_version) {
          throw new AppError('STALE_CONTENT_VERSION', '章节内容已更新，请先以新版本继续后再存档')
        }
      }

      const existing = await lockSlot(scope, input.slot)
      if (existing && input.overwrite !== true) {
        throw new AppError('SAVE_SLOT_CONFLICT', `槽位 ${input.slot} 已有存档`, { slot: input.slot })
      }

      const name = sanitizeText(input.name ?? existing?.name ?? `存档 ${input.slot}`, 20) || `存档 ${input.slot}`

      const variableRows = await scope.query<{ key: string; value: Scalar }>(
        'SELECT key, value FROM player_variables WHERE user_id = $1',
      )
      const clueRows = await scope.query<{ code: string }>(
        `SELECT c.code FROM player_clues pc
         JOIN story_clues c ON c.id = pc.clue_id
         WHERE pc.user_id = $1
         ORDER BY pc.granted_at, c.code`,
      )

      await writeSlotVersion(scope, existing, {
        slot: input.slot,
        name,
        origin: 'cloud',
        chapterId: state?.current_chapter_id ?? null,
        chapterVersion: state?.current_chapter_version ?? null,
        nodeId: state?.current_node_id ?? null,
        variables: Object.fromEntries(variableRows.rows.map((r) => [r.key, r.value])),
        clueIds: clueRows.rows.map((r) => r.code),
      })

      const saved = await scope.query<SaveRow>(`${SAVE_SELECT} WHERE s.user_id = $1 AND s.slot = $2`, [input.slot])
      return toSaveSlot(saved.rows[0])
    },
  })
}

/**
 * 读取存档并恢复档案：写入事件记录（AC-11）。
 * 章节版本不同但节点仍存在 → 允许读取并提示；节点已不存在 → 拒绝（SAVE_NODE_MISSING）。
 */
export async function loadSave(
  db: Database,
  userId: string,
  idempotencyKey: string,
  slot: number,
): Promise<{ replay: boolean; value: LoadSaveResult }> {
  return withIdempotency(db, {
    userId,
    key: idempotencyKey,
    endpoint: `POST /api/game/me/saves/${slot}/load`,
    request: { slot },
    handler: async (tx) => {
      const scope = forUser(tx, userId)
      const saveRows = await scope.query<SaveRow & { save_id: string }>(
        `${SAVE_SELECT} WHERE s.user_id = $1 AND s.slot = $2 FOR UPDATE OF s`,
        [slot],
      )
      const save = saveRows.rows[0]
      if (!save) throw new AppError('NOT_FOUND', `槽位 ${slot} 没有存档`)

      let chapterId: string | null = null
      let chapterVersion: number | null = null
      let nodeId: string | null = null
      let contentUpdated = false

      if (save.chapter_id) {
        const chapterRows = await tx.query<{ id: string; version: number; status: string }>(
          'SELECT id, version, status FROM story_chapters WHERE id = $1 AND deleted_at IS NULL',
          [save.chapter_id],
        )
        const chapter = chapterRows.rows[0]
        if (!chapter || chapter.status !== 'published') {
          throw new AppError('CONTENT_NOT_PUBLISHED', '存档所属章节已下架，无法读取')
        }
        chapterId = chapter.id
        chapterVersion = chapter.version
        contentUpdated = save.chapter_version !== chapter.version

        if (save.node_id) {
          const nodeRows = await tx.query<{ id: string }>(
            'SELECT id FROM story_nodes WHERE chapter_id = $1 AND version = $2 AND code = $3',
            [chapter.id, chapter.version, save.node_code],
          )
          const node = nodeRows.rows[0]
          if (!node) {
            throw new AppError('SAVE_NODE_MISSING', '存档所在节点在新版本中已不存在，无法直接读取', {
              slot,
              chapterId: save.chapter_code,
            })
          }
          nodeId = node.id
        }
      }

      const storyRows = await tx.query<{ id: string }>('SELECT id FROM stories WHERE slug = $1', [STORY_SLUG])
      const storyId = storyRows.rows[0].id

      const eventRows = await scope.query<{ id: string }>(
        `INSERT INTO player_event_records
           (user_id, idempotency_key, action_type, chapter_id, chapter_version, node_id, action_payload, result)
         VALUES ($1, $2, 'load_save', $3, $4, $5, $6, $7)
         RETURNING id`,
        [
          idempotencyKey,
          chapterId,
          chapterVersion,
          nodeId,
          JSON.stringify({ slot }),
          JSON.stringify({ contentUpdated, clueCount: save.clue_ids.length }),
        ],
      )
      const eventId = eventRows.rows[0].id

      // 恢复变量
      await scope.query('DELETE FROM player_variables WHERE user_id = $1')
      for (const [key, value] of Object.entries(save.variables)) {
        if (!/^[a-z][a-z0-9_]{0,63}$/.test(key)) continue
        if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') continue
        await scope.query(
          'INSERT INTO player_variables (user_id, key, value) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING',
          [key, JSON.stringify(value)],
        )
      }

      // 恢复线索为存档快照（已下架或不存在的线索跳过并计数）
      await scope.query('DELETE FROM player_clues WHERE user_id = $1')
      const validClues = await tx.query<{ id: string; code: string }>(
        `SELECT id, code FROM story_clues
         WHERE code = ANY($1::text[]) AND status = 'published' AND deleted_at IS NULL`,
        [save.clue_ids],
      )
      for (const clue of validClues.rows) {
        await scope.query(
          `INSERT INTO player_clues (user_id, clue_id, chapter_id, chapter_version, source_node_id, event_id)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (user_id, clue_id) DO NOTHING`,
          [clue.id, chapterId, chapterVersion, nodeId, eventId],
        )
      }
      const cluesSkipped = save.clue_ids.length - validClues.rows.length

      // 存档快照里的 skill_* 派生数值可能落后于当前技能等级：按当前等级重算写回
      await persistSkillVariables(tx, userId)

      await scope.query(
        `INSERT INTO player_story_states (user_id, story_id, current_chapter_id, current_chapter_version, current_node_id)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (user_id, story_id) DO UPDATE SET
           current_chapter_id = EXCLUDED.current_chapter_id,
           current_chapter_version = EXCLUDED.current_chapter_version,
           current_node_id = EXCLUDED.current_node_id,
           updated_at = now()`,
        [storyId, chapterId, chapterVersion, nodeId],
      )

      if (chapterId && chapterVersion) {
        // 保留已有 completed 状态（读档到结局节点后仍可重玩已通关章节）；
        // 未完成过的章节才记为 in_progress，并同步 last_node_id。
        await scope.query(
          `INSERT INTO player_progress (user_id, chapter_id, chapter_version, status, last_node_id)
           VALUES ($1, $2, $3, 'in_progress', $4)
           ON CONFLICT (user_id, chapter_id, chapter_version) DO UPDATE SET last_node_id = EXCLUDED.last_node_id`,
          [chapterId, chapterVersion, nodeId],
        )
      } else {
        // 读取空存档：当前位置已清空，同步移除本故事遗留的 in_progress 进度，避免与当前状态不一致。
        await scope.query(
          `DELETE FROM player_progress pp
           USING story_chapters c
           JOIN stories s ON s.id = c.story_id
           WHERE pp.user_id = $1 AND pp.chapter_id = c.id AND s.slug = $2 AND pp.status = 'in_progress'`,
          [STORY_SLUG],
        )
      }

      await recountProfile(scope)

      return { save: toSaveSlot(save), contentUpdated, cluesSkipped }
    },
  })
}

export async function deleteSave(
  db: Database,
  userId: string,
  idempotencyKey: string,
  slot: number,
): Promise<{ replay: boolean; value: { deleted: true; slot: number } }> {
  return withIdempotency(db, {
    userId,
    key: idempotencyKey,
    endpoint: `DELETE /api/game/me/saves/${slot}`,
    request: { slot },
    handler: async (tx: TxHandle) => {
      const scope = forUser(tx, userId)
      const deleted = await scope.query<{ id: string }>(
        'DELETE FROM save_slots WHERE user_id = $1 AND slot = $2 RETURNING id',
        [slot],
      )
      if (deleted.rows.length === 0) throw new AppError('NOT_FOUND', `槽位 ${slot} 没有存档`)
      return { deleted: true as const, slot }
    },
  })
}

/**
 * 注销并清除当前主体的全部数据（对应 resetAll）。
 * - 游客：删除主体（级联清除玩家数据与会话），并立即签发新的游客会话；
 * - 账号：必须校验密码，删除账号与全部数据，不自动创建新会话。
 * 幂等以"终态一致"实现：重复调用后该主体的数据都不存在。
 */
export async function resetAll(
  deps: PlayersDeps,
  auth: AuthContext,
  input: { password?: string },
  meta: SessionMeta,
): Promise<AuthResult | null> {
  if (auth.kind === 'account') {
    if (!input.password) throw new AppError('VALIDATION_FAILED', '注销账号需要输入密码确认')
    const { rows } = await deps.db.query<{ password_hash: string }>(
      "SELECT password_hash FROM users WHERE id = $1 AND kind = 'account'",
      [auth.userId],
    )
    if (!rows[0] || !(await verifyPassword(input.password, rows[0].password_hash))) {
      throw new AppError('INVALID_CREDENTIALS', '密码不正确')
    }
  }

  await deps.db.query('DELETE FROM users WHERE id = $1', [auth.userId])

  if (auth.kind === 'account') return null
  return createGuest(deps, meta)
}
