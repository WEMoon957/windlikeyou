import type { Config } from '../../config'
import type { Database, Queryable, TxHandle } from '../../database/client'
import { AppError } from '../../errors'
import { peekIdempotency, withIdempotency } from '../../middleware/idempotency'
import { issueSession, pruneExpired } from '../../middleware/session'
import type { SessionMeta } from '../../middleware/session'
import type { Mailer } from '../../services/mailer'
import {
  hashPassword,
  hashToken,
  maskEmail,
  newVerificationCode,
  safeEqual,
  verifyPassword,
} from '../../utils/crypto'

export interface AuthDeps {
  db: Database
  config: Config
  mailer: Mailer
}

/** 与前端 GuestSession DTO 对应：guestId 是服务端签发的主体 ID */
export interface SessionDto {
  guestId: string
  createdAt: string
  account: null | { accountId: string; maskedEmail: string }
}

export interface AuthResult {
  token: string
  ttlDays: number
  session: SessionDto
}

export const CODE_TTL_MINUTES = 15
export const MAX_CODE_ATTEMPTS = 5
const CODE_COOLDOWN_SECONDS = 60
const INVALID_CODE = () => new AppError('INVALID_CODE', '验证码不正确或已失效')
const INVALID_CREDENTIALS = () => new AppError('INVALID_CREDENTIALS', '邮箱或密码不正确')

let dummyHash: Promise<string> | null = null
const getDummyHash = () => (dummyHash ??= hashPassword('timing-equalizer-not-a-real-password-0'))

export async function sessionDto(tx: Queryable, userId: string): Promise<SessionDto> {
  const { rows } = await tx.query<{ id: string; created_at: Date; email: string | null; kind: string }>(
    'SELECT id, created_at, email, kind FROM users WHERE id = $1',
    [userId],
  )
  const user = rows[0]
  if (!user) throw new AppError('AUTH_REQUIRED', '会话主体不存在')
  return {
    guestId: user.id,
    createdAt: new Date(user.created_at).toISOString(),
    account:
      user.kind === 'account' && user.email
        ? { accountId: user.id, maskedEmail: maskEmail(user.email) }
        : null,
  }
}

async function issueFor(
  tx: Queryable,
  deps: AuthDeps,
  userId: string,
  kind: 'guest' | 'account',
  meta: SessionMeta,
): Promise<AuthResult> {
  const ttlDays = kind === 'account' ? deps.config.SESSION_TTL_ACCOUNT_DAYS : deps.config.SESSION_TTL_GUEST_DAYS
  const { token } = await issueSession(tx, userId, kind, ttlDays, meta)
  return { token, ttlDays, session: await sessionDto(tx, userId) }
}

/** 创建游客主体与会话（首次进入） */
export async function createGuest(deps: AuthDeps, meta: SessionMeta): Promise<AuthResult> {
  await pruneExpired(deps.db)
  return deps.db.withTransaction(async (tx) => {
    const { rows } = await tx.query<{ id: string }>("INSERT INTO users (kind) VALUES ('guest') RETURNING id")
    const userId = rows[0].id
    await tx.query('INSERT INTO player_profiles (user_id) VALUES ($1)', [userId])
    return issueFor(tx, deps, userId, 'guest', meta)
  })
}

/**
 * 发送邮箱验证码。响应恒为成功，不区分邮箱是否已注册：
 * - 注册用途且邮箱已注册：不发验证码，改为通知邮箱主人（避免账号枚举）；
 * - 同一邮箱 60 秒内重复请求：静默忽略。
 */
export async function sendVerificationCode(
  deps: AuthDeps,
  input: { email: string; purpose: 'register' | 'bind' },
): Promise<void> {
  const { email, purpose } = input

  const registered = await deps.db.query(
    "SELECT 1 FROM users WHERE lower(email) = lower($1) AND kind = 'account'",
    [email],
  )
  if (purpose === 'register' && registered.rows.length > 0) {
    // 通知邮件独立冷却：用 purpose='notify' 的占位行记录，避免与真实验证码混淆
    const notified = await deps.db.query(
      `SELECT 1 FROM email_verification_tokens
       WHERE lower(email) = lower($1) AND purpose = 'notify'
         AND created_at > now() - make_interval(secs => $2::int)`,
      [email, CODE_COOLDOWN_SECONDS],
    )
    if (notified.rows.length > 0) return
    await deps.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO email_verification_tokens (email, purpose, token_hash, expires_at, consumed_at)
         VALUES ($1, 'notify', $2, now() + make_interval(mins => $3::int), now())`,
        [email, hashToken(newVerificationCode()), CODE_TTL_MINUTES],
      )
    })
    await deps.mailer.send({
      to: email,
      subject: '《枫国纪事》账号提示',
      text: '该邮箱已注册账号。请直接登录；忘记密码可使用「找回密码」。',
    })
    return
  }

  const recent = await deps.db.query(
    `SELECT 1 FROM email_verification_tokens
     WHERE lower(email) = lower($1) AND purpose = $2
       AND created_at > now() - make_interval(secs => $3::int)`,
    [email, purpose, CODE_COOLDOWN_SECONDS],
  )
  if (recent.rows.length > 0) return

  const code = newVerificationCode()
  await deps.db.withTransaction(async (tx) => {
    await tx.query(
      `UPDATE email_verification_tokens SET consumed_at = now()
       WHERE lower(email) = lower($1) AND purpose = $2 AND consumed_at IS NULL`,
      [email, purpose],
    )
    await tx.query(
      `INSERT INTO email_verification_tokens (email, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(mins => $4::int))`,
      [email, purpose, hashToken(code), CODE_TTL_MINUTES],
    )
  })
  await deps.mailer.send({
    to: email,
    subject: '《枫国纪事》邮箱验证码',
    text: `您的验证码是 ${code}，${CODE_TTL_MINUTES} 分钟内有效。请勿转发给他人。`,
  })
}

interface TokenRow {
  id: string
  token_hash: string
  attempts: number
  valid: boolean
}

/** 校验并消费一次性验证码；失败时错误次数单独提交（不随业务事务回滚） */
async function consumeCode(
  db: Database,
  selectSql: string,
  params: unknown[],
  table: 'email_verification_tokens' | 'password_reset_tokens',
  code: string,
): Promise<void> {
  const { rows } = await db.query<TokenRow>(selectSql, params)
  const row = rows[0]
  const ok =
    !!row && row.valid && row.attempts < MAX_CODE_ATTEMPTS && safeEqual(hashToken(code), row.token_hash)
  if (!ok) {
    if (row) await db.query(`UPDATE ${table} SET attempts = attempts + 1 WHERE id = $1`, [row.id])
    throw INVALID_CODE()
  }
  const consumed = await db.query(
    `UPDATE ${table} SET consumed_at = now() WHERE id = $1 AND consumed_at IS NULL RETURNING id`,
    [row.id],
  )
  if (consumed.rows.length === 0) throw INVALID_CODE()
}

const LATEST_EMAIL_CODE_SQL = `
  SELECT id, token_hash, attempts, (expires_at > now() AND consumed_at IS NULL) AS valid
  FROM email_verification_tokens
  WHERE lower(email) = lower($1) AND purpose = $2
  ORDER BY created_at DESC
  LIMIT 1`

const LATEST_RESET_CODE_SQL = `
  SELECT t.id, t.token_hash, t.attempts, (t.expires_at > now() AND t.consumed_at IS NULL) AS valid
  FROM password_reset_tokens t
  JOIN users u ON u.id = t.user_id
  WHERE lower(u.email) = lower($1) AND u.kind = 'account' AND u.status = 'active'
  ORDER BY t.created_at DESC
  LIMIT 1`

/** 注册：邮箱验证码通过后创建账号并登录 */
export async function register(
  deps: AuthDeps,
  input: { email: string; password: string; code: string },
  meta: SessionMeta,
): Promise<AuthResult> {
  await consumeCode(deps.db, LATEST_EMAIL_CODE_SQL, [input.email, 'register'], 'email_verification_tokens', input.code)
  const passwordHash = await hashPassword(input.password)
  await pruneExpired(deps.db)
  return deps.db.withTransaction(async (tx) => {
    const exists = await tx.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [input.email])
    if (exists.rows.length > 0) throw new AppError('EMAIL_IN_USE', '该邮箱已注册，请直接登录')
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO users (kind, email, password_hash, email_verified_at)
       VALUES ('account', $1, $2, now()) RETURNING id`,
      [input.email, passwordHash],
    )
    const userId = rows[0].id
    await tx.query('INSERT INTO player_profiles (user_id) VALUES ($1)', [userId])
    return issueFor(tx, deps, userId, 'account', meta)
  })
}

const BIND_ENDPOINT = 'POST /api/game/session/bind'

interface BindRequest {
  email: string
  password: string
  code: string
}

/** 幂等指纹不包含 sessionId：绑定成功后旧会话即被撤销，重放可能来自重新登录后的新会话 */
const bindRequestOf = (input: BindRequest) => ({
  email: input.email,
  password: input.password,
  code: input.code,
})

const bindIdempotencyOptions = (
  deps: AuthDeps,
  userId: string,
  meta: SessionMeta,
  key: string,
  request: BindRequest,
  handler: (tx: TxHandle) => Promise<AuthResult>,
) => ({
  userId,
  key,
  endpoint: BIND_ENDPOINT,
  request,
  handler,
  // 明文会话 token 只出现在本次响应中，不写入 idempotency_keys.response_body
  persist: (value: AuthResult) => value.session,
  // 重放时重新签发同主体（此时已是账号）的会话，而不是回放已被撤销的旧 token
  replay: (tx: TxHandle) => issueFor(tx, deps, userId, 'account', meta),
})

/** 仅重放已完成的绑定请求；没有已完成记录时保持 AUTH_REQUIRED，不执行任何绑定写入 */
async function replayCompletedBind(
  deps: AuthDeps,
  userId: string,
  key: string,
  request: BindRequest,
  meta: SessionMeta,
): Promise<{ replay: boolean; value: AuthResult }> {
  return withIdempotency(
    deps.db,
    bindIdempotencyOptions(deps, userId, meta, key, request, async () => {
      throw new AppError('AUTH_REQUIRED', '请先进入游戏（缺少有效会话）')
    }),
  )
}

/**
 * 游客绑定账号：把当前游客主体原地升级为账号（同一 user_id，云端游客数据自然保留），
 * 旧游客会话作废并签发账号会话。邮箱已注册时拒绝（此时用户应直接登录）。
 *
 * 幂等：先探测已有幂等记录，已完成/进行中的同键请求直接等待并重放，不再消费验证码；
 * 首次执行才校验并消费验证码、哈希密码。响应缓存只保存 SessionDto，不保存明文 token。
 */
export async function bindGuest(
  deps: AuthDeps,
  input: { guestUserId: string; sessionId: string; email: string; password: string; code: string },
  meta: SessionMeta,
  idempotencyKey: string,
): Promise<{ replay: boolean; value: AuthResult }> {
  const request = bindRequestOf(input)
  const peeked = await peekIdempotency(deps.db, {
    userId: input.guestUserId,
    key: idempotencyKey,
    endpoint: BIND_ENDPOINT,
    request,
  })

  if (peeked !== 'none') {
    return replayCompletedBind(deps, input.guestUserId, idempotencyKey, request, meta)
  }

  // 验证码错误计数需要独立于业务事务提交（失败次数不能随绑定事务回滚）
  const passwordHash = await hashPassword(input.password)
  try {
    await consumeCode(deps.db, LATEST_EMAIL_CODE_SQL, [input.email, 'bind'], 'email_verification_tokens', input.code)
  } catch (err) {
    if (err instanceof AppError && err.code === 'INVALID_CODE') {
      // 并发同键请求可能已先完成并消费了验证码：此时重放首次结果，而不是返回 INVALID_CODE
      const replayed = await replayCompletedBind(deps, input.guestUserId, idempotencyKey, request, meta).catch(() => null)
      if (replayed) return replayed
    }
    throw err
  }

  return withIdempotency(
    deps.db,
    bindIdempotencyOptions(deps, input.guestUserId, meta, idempotencyKey, request, async (tx) => {
      const exists = await tx.query('SELECT 1 FROM users WHERE lower(email) = lower($1)', [input.email])
      if (exists.rows.length > 0) {
        throw new AppError('EMAIL_IN_USE', '该邮箱已注册，请直接登录后迁移本机数据')
      }
      const updated = await tx.query<{ id: string }>(
        `UPDATE users
         SET kind = 'account', email = $2, password_hash = $3, email_verified_at = now(), updated_at = now()
         WHERE id = $1 AND kind = 'guest' AND status = 'active'
         RETURNING id`,
        [input.guestUserId, input.email, passwordHash],
      )
      if (updated.rows.length === 0) throw new AppError('FORBIDDEN', '当前会话不是可绑定的游客会话')
      await tx.query('INSERT INTO player_profiles (user_id) VALUES ($1) ON CONFLICT DO NOTHING', [input.guestUserId])
      await tx.query('UPDATE user_sessions SET revoked_at = now() WHERE id = $1', [input.sessionId])
      return issueFor(tx, deps, input.guestUserId, 'account', meta)
    }),
  )
}

/**
 * 已撤销会话持有者的幂等重放入口：绑定响应丢失后，客户端仍持有旧游客 token，
 * 路由已确认该 token 对应一个已撤销的会话；这里只在同键同请求体且已完成绑定时重放。
 */
export async function replayBindForRevokedSession(
  deps: AuthDeps,
  input: { userId: string } & BindRequest,
  meta: SessionMeta,
  idempotencyKey: string,
): Promise<AuthResult> {
  const replayed = await replayCompletedBind(
    deps,
    input.userId,
    idempotencyKey,
    bindRequestOf(input),
    meta,
  )
  return replayed.value
}

/** 登录：账号不存在与密码错误返回同一错误，且都执行一次哈希校验以拉平耗时 */
export async function login(
  deps: AuthDeps,
  input: { email: string; password: string },
  meta: SessionMeta,
): Promise<AuthResult> {
  const { rows } = await deps.db.query<{ id: string; password_hash: string }>(
    `SELECT id, password_hash FROM users
     WHERE lower(email) = lower($1) AND kind = 'account' AND status = 'active'`,
    [input.email],
  )
  const user = rows[0]
  if (!user) {
    await verifyPassword(input.password, await getDummyHash())
    throw INVALID_CREDENTIALS()
  }
  if (!(await verifyPassword(input.password, user.password_hash))) throw INVALID_CREDENTIALS()

  await pruneExpired(deps.db)
  return deps.db.withTransaction((tx) => issueFor(tx, deps, user.id, 'account', meta))
}

export async function logout(deps: AuthDeps, sessionId: string): Promise<void> {
  await deps.db.query('UPDATE user_sessions SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [
    sessionId,
  ])
}

/** 找回密码：无论账号是否存在都返回成功，只在账号存在时发验证码 */
export async function requestPasswordReset(deps: AuthDeps, input: { email: string }): Promise<void> {
  const { rows } = await deps.db.query<{ id: string }>(
    `SELECT id FROM users WHERE lower(email) = lower($1) AND kind = 'account' AND status = 'active'`,
    [input.email],
  )
  const user = rows[0]
  if (!user) return

  const recent = await deps.db.query(
    `SELECT 1 FROM password_reset_tokens
     WHERE user_id = $1 AND created_at > now() - make_interval(secs => $2::int)`,
    [user.id, CODE_COOLDOWN_SECONDS],
  )
  if (recent.rows.length > 0) return

  const code = newVerificationCode()
  await deps.db.withTransaction(async (tx) => {
    await tx.query(
      'UPDATE password_reset_tokens SET consumed_at = now() WHERE user_id = $1 AND consumed_at IS NULL',
      [user.id],
    )
    await tx.query(
      `INSERT INTO password_reset_tokens (user_id, token_hash, expires_at)
       VALUES ($1, $2, now() + make_interval(mins => $3::int))`,
      [user.id, hashToken(code), CODE_TTL_MINUTES],
    )
  })
  await deps.mailer.send({
    to: input.email,
    subject: '《枫国纪事》找回密码',
    text: `您正在重置密码，验证码是 ${code}，${CODE_TTL_MINUTES} 分钟内有效。若非本人操作，请忽略本邮件。`,
  })
}

/** 重置密码：验证码通过后改密，并作废该账号的全部会话 */
export async function confirmPasswordReset(
  deps: AuthDeps,
  input: { email: string; code: string; newPassword: string },
): Promise<void> {
  await consumeCode(deps.db, LATEST_RESET_CODE_SQL, [input.email], 'password_reset_tokens', input.code)
  const passwordHash = await hashPassword(input.newPassword)
  await deps.db.withTransaction(async (tx) => {
    const { rows } = await tx.query<{ id: string }>(
      `UPDATE users SET password_hash = $2, updated_at = now()
       WHERE lower(email) = lower($1) AND kind = 'account' AND status = 'active'
       RETURNING id`,
      [input.email, passwordHash],
    )
    const user = rows[0]
    if (!user) throw INVALID_CODE()
    await tx.query('UPDATE user_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL', [user.id])
  })
}
