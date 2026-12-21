import type { Request } from 'express'
import type { Database, TxHandle } from '../database/client'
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
  const requestHash = sha256(canonicalJson({ endpoint: call.endpoint, request: call.request }))

  return db.withTransaction(async (tx) => {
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
      return { replay: true, value: row.response_body as T }
    }

    const value = await call.handler(tx)
    await tx.query(
      `UPDATE idempotency_keys
       SET response_status = 200, response_body = $3, completed_at = now()
       WHERE user_id = $1 AND key = $2`,
      [call.userId, call.key, JSON.stringify(value ?? null)],
    )
    return { replay: false, value }
  })
}
