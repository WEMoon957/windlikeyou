import type { UserScope } from '../../database/repositories/userScope'
import type { Scalar } from '../advance/engine'

export interface SlotWriteInput {
  slot: number
  name: string
  origin: 'cloud' | 'local_migration'
  chapterId: string | null
  chapterVersion: number | null
  nodeId: string | null
  variables: Record<string, Scalar>
  clueIds: string[]
}

export interface ExistingSlot {
  id: string
  name: string
}

/** 锁定槽位行（不存在则返回 null）；同一槽位的并发写入由此串行 */
export async function lockSlot(scope: UserScope, slot: number): Promise<ExistingSlot | null> {
  const { rows } = await scope.query<ExistingSlot>(
    'SELECT id, name FROM save_slots WHERE user_id = $1 AND slot = $2 FOR UPDATE',
    [slot],
  )
  return rows[0] ?? null
}

/**
 * 写入槽位：每次写入追加一行 save_versions（版本化），并把槽位指针指向最新版本。
 * 保留最近 20 个版本，历史不无限增长。所有语句都以 $1（当前会话用户）约束归属。
 */
export async function writeSlotVersion(
  scope: UserScope,
  existing: ExistingSlot | null,
  input: SlotWriteInput,
): Promise<void> {
  let saveId: string
  let versionNo = 1

  if (existing) {
    saveId = existing.id
    const maxRows = await scope.query<{ next: number }>(
      `SELECT coalesce(max(v.version_no), 0) + 1 AS next
       FROM save_versions v
       JOIN save_slots s ON s.id = v.save_id
       WHERE s.user_id = $1 AND v.save_id = $2`,
      [saveId],
    )
    versionNo = maxRows.rows[0].next
  } else {
    const inserted = await scope.query<{ id: string }>(
      'INSERT INTO save_slots (user_id, slot, name, origin) VALUES ($1, $2, $3, $4) RETURNING id',
      [input.slot, input.name, input.origin],
    )
    saveId = inserted.rows[0].id
  }

  const versionRows = await scope.query<{ id: string }>(
    `INSERT INTO save_versions (save_id, version_no, chapter_id, chapter_version, node_id, variables, clue_ids)
     SELECT s.id, $2, $3, $4, $5, $6, $7
     FROM save_slots s
     WHERE s.user_id = $1 AND s.id = $8
     RETURNING id`,
    [
      versionNo,
      input.chapterId,
      input.chapterVersion,
      input.nodeId,
      JSON.stringify(input.variables),
      input.clueIds,
      saveId,
    ],
  )

  await scope.query(
    'UPDATE save_slots SET name = $2, current_version_id = $3, updated_at = now() WHERE user_id = $1 AND id = $4',
    [input.name, versionRows.rows[0].id, saveId],
  )
  await scope.query(
    `DELETE FROM save_versions v
     USING save_slots s
     WHERE v.save_id = s.id AND s.user_id = $1 AND v.save_id = $2 AND v.version_no <= $3 - 20`,
    [saveId, versionNo],
  )
}
