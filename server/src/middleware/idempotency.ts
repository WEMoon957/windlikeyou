import type { Request } from 'express'
import type { Database, Queryable, TxHandle } from '../database/client'
import { AppError } from '../errors'
import { canonicalJson, sha256 } from '../utils/crypto'

const KEY_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/

/** 写接口必须携带 Idempotency-Key；缺失或格式不对直接拒绝 */
export function requireIdempotencyKey(req: Request): string {
  const key = req.header('idempotency-key')
  if (!key) {
    throw new AppError('IDEMPOTENCY_KEY_REQUIRED', '写请求必须携带 Idempotency-Key 请求头')
  }
  if (!KEY_PATTERN.test(key)) {
    throw new AppError('VALIDATION_FAILED', 'Idempotency-Key 格式无效（8–128 位字母、数字或 . _ : -）')
  }
  return key
}

export interface IdempotentCall<T> {
  userId: string
  key: string
  endpoint: string
  request: unknown
  handler: (tx: TxHandle) => Promise<T>
  /**
   * 写入 idempotency_keys.response_body 的内容；默认保存 handler 返回值。
   * 含明文凭证（如会话 token）的响应必须只保存安全 DTO，并通过 replay 在重放时重建返回值。
   */
  persist?: (value: T) => unknown
  /** 命中已完成记录时重建返回值；默认直接返回缓存的 response_body */
  replay?: (tx: TxHandle, stored: unknown) => Promise<T> | T
}

export function idempotencyRequestHash(endpoint: string, request: unknown): string {
  return sha256(canonicalJson({ endpoint, request }))
}

export type IdempotencyPeek = 'none' | 'pending' | 'completed'

/**
 * 只读探测幂等键状态，供需要在占用幂等键之前做前置动作（例如消费验证码/哈希密码）的
 * 特殊流程判断是否可以直接重放。同键不同请求体立即按 IDEMPOTENCY_CONFLICT 拒绝。
 */
export async function peekIdempotency(
  db: Queryable,
  call: Pick<IdempotentCall<unknown>, 'userId' | 'key' | 'endpoint' | 'request'>,
): Promise<IdempotencyPeek> {
  const requestHash = idempotencyRequestHash(call.endpoint, call.request)
  const { rows } = await db.query<{ request_hash: string; response_body: unknown }>(
    'SELECT request_hash, response_body FROM idempotency_keys WHERE user_id = $1 AND key = $2',
    [call.userId, call.key],
  )
  const row = rows[0]
  if (!row) return 'none'
  if (row.request_hash !== requestHash) {
    throw new AppError('IDEMPOTENCY_CONFLICT', '该幂等键已用于另一个请求')
  }
  return row.response_body === null ? 'pending' : 'completed'
}

export interface IdempotentResult<T> {
  replay: boolean
  value: T
}

/**
 * 幂等执行：在同一事务里先占位 (user_id, key)，再执行 handler，最后写回响应。
 * - 并发同键：后到者阻塞到先到者提交，然后读到首次结果（不会重复发放）。
 * - 同键不同请求体：IDEMPOTENCY_CONFLICT。
 * - handler 抛错：整体回滚，占位一并撤销，可安全重试。
 */
export async function withIdempotency<T>(
  db: Database,
  call: IdempotentCall<T>,
): Promise<IdempotentResult<T>> {
  const requestHash = idempotencyRequestHash(call.endpoint, call.request)

  return db.withTransaction(async (tx) => {
    // 玩家写路径统一先锁一定存在的用户行：即使 player_story_states 尚未建立，
    // 同一用户的 advance / loadSave / writeSave / migration 也会严格串行，避免 0 行 FOR UPDATE 失效。
    await tx.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [call.userId])

    const inserted = await tx.query<{ user_id: string }>(
      `INSERT INTO idempotency_keys (user_id, key, endpoint, request_hash)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, key) DO NOTHING
       RETURNING user_id`,
      [call.userId, call.key, call.endpoint, requestHash],
    )

    if (inserted.rows.length === 0) {
      const existing = await tx.query<{ request_hash: string; response_body: unknown }>(
        'SELECT request_hash, response_body FROM idempotency_keys WHERE user_id = $1 AND key = $2',
        [call.userId, call.key],
      )
      const row = existing.rows[0]
      if (!row || row.request_hash !== requestHash) {
        throw new AppError('IDEMPOTENCY_CONFLICT', '该幂等键已用于另一个请求')
      }
      if (row.response_body === null) {
        throw new AppError('IDEMPOTENCY_CONFLICT', '该幂等键的上一次请求尚未完成')
      }
      const replayed = call.replay ? await call.replay(tx, row.response_body) : (row.response_body as T)
      return { replay: true, value: replayed }
    }

    const value = await call.handler(tx)
    const persisted = call.persist ? call.persist(value) : value
    await tx.query(
      `UPDATE idempotency_keys
       SET response_status = 200, response_body = $3, completed_at = now()
       WHERE user_id = $1 AND key = $2`,
      [call.userId, call.key, JSON.stringify(persisted ?? null)],
    )
    return { replay: false, value }
  })
}
