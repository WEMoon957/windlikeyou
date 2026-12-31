import type { NextFunction, Request, Response } from 'express'
import type { Config } from '../config'
import type { Database, Queryable } from '../database/client'
import { AppError } from '../errors'
import type { AuthContext } from '../types'
import { hashToken, newSessionToken } from '../utils/crypto'

export interface SessionMeta {
  userAgent: string | null
  ipHash: string | null
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {}
  if (!header) return out
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq <= 0) continue
    const key = part.slice(0, eq).trim()
    const raw = part.slice(eq + 1).trim()
    try {
      out[key] = decodeURIComponent(raw)
    } catch {
      out[key] = raw
    }
  }
  return out
}

/** 令牌来源：HttpOnly Cookie（主）；Authorization: Bearer（独立 API 备用方案与测试用） */
export function readSessionToken(req: Request, cookieName: string): string | null {
  const auth = req.header('authorization')
  if (auth && auth.toLowerCase().startsWith('bearer ')) {
    const token = auth.slice(7).trim()
    if (token) return token
  }
  return parseCookies(req.header('cookie'))[cookieName] ?? null
}

const SAME_SITE_HEADER: Record<Config['SESSION_COOKIE_SAME_SITE'], string> = {
  lax: 'SameSite=Lax',
  strict: 'SameSite=Strict',
  none: 'SameSite=None',
}

/**
 * 会话 Cookie 的公共属性（签发与清除共用，保证两者属性一致才能真正删掉）：
 * - SameSite 由 SESSION_COOKIE_SAME_SITE 决定：跨源部署（独立 API 方案）需要 None；
 * - SameSite=None 必须同时带 Secure，否则浏览器直接丢弃该 Cookie；
 * - Secure 由 SESSION_COOKIE_SECURE 决定：auto=按请求判定，always/never 强制。
 */
export function sessionCookieAttrs(config: Config, secure: boolean): string[] {
  const attrs = ['Path=/', 'HttpOnly', SAME_SITE_HEADER[config.SESSION_COOKIE_SAME_SITE]]
  if (secure || config.SESSION_COOKIE_SAME_SITE === 'none') attrs.push('Secure')
  return attrs
}

export function setSessionCookie(
  res: Response,
  config: Config,
  token: string,
  ttlDays: number,
  secure: boolean,
): void {
  const parts = [
    `${config.SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    ...sessionCookieAttrs(config, secure),
    `Max-Age=${ttlDays * 86400}`,
  ]
  res.setHeader('Set-Cookie', parts.join('; '))
}

export function clearSessionCookie(res: Response, config: Config, secure: boolean): void {
  const parts = [
    `${config.SESSION_COOKIE_NAME}=`,
    ...sessionCookieAttrs(config, secure),
    'Max-Age=0',
  ]
  res.setHeader('Set-Cookie', parts.join('; '))
}

export const isSecureRequest = (req: Request, config: Config): boolean => {
  if (config.SESSION_COOKIE_SECURE === 'always') return true
  if (config.SESSION_COOKIE_SECURE === 'never') return false
  return config.isProduction || req.secure || req.header('x-forwarded-proto') === 'https'
}

/** 签发会话：只把令牌哈希写入数据库，明文只在本次响应里交给 Cookie */
export async function issueSession(
  tx: Queryable,
  userId: string,
  kind: 'guest' | 'account',
  ttlDays: number,
  meta: SessionMeta,
): Promise<{ token: string; sessionId: string }> {
  const token = newSessionToken()
  const { rows } = await tx.query<{ id: string }>(
    `INSERT INTO user_sessions (user_id, token_hash, kind, expires_at, user_agent, ip_hash)
     VALUES ($1, $2, $3, now() + make_interval(days => $4::int), $5, $6)
     RETURNING id`,
    [userId, hashToken(token), kind, ttlDays, meta.userAgent, meta.ipHash],
  )
  return { token, sessionId: rows[0].id }
}

interface SessionRow {
  session_id: string
  kind: 'guest' | 'account'
  user_id: string
  role: 'player' | 'author' | 'admin'
  email: string | null
  last_seen_at: Date | string
  ttl_days: number
}

/** 解析会话并挂到 req.auth；无有效会话时静默放行（由 requireSession 决定是否拒绝） */
export function createSessionResolver(db: Database, config: Config) {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const token = readSessionToken(req, config.SESSION_COOKIE_NAME)
      if (!token) return next()

      const { rows } = await db.query<SessionRow>(
        `SELECT s.id AS session_id, s.kind, s.last_seen_at, u.id AS user_id, u.role, u.email,
                CASE WHEN s.kind = 'account' THEN $2::int ELSE $3::int END AS ttl_days
         FROM user_sessions s
         JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = $1
           AND s.revoked_at IS NULL
           AND s.expires_at > now()
           AND u.status = 'active'`,
        [hashToken(token), config.SESSION_TTL_ACCOUNT_DAYS, config.SESSION_TTL_GUEST_DAYS],
      )
      const row = rows[0]
      if (!row) return next()

      const auth: AuthContext = {
        userId: row.user_id,
        sessionId: row.session_id,
        kind: row.kind,
        role: row.role,
        email: row.email,
      }
      req.auth = auth

      // 滑动续期：距上次活跃超过 5 分钟才写库，且只在剩余不足一半时顺延
      const lastSeen = new Date(row.last_seen_at).getTime()
      if (Date.now() - lastSeen > 5 * 60_000) {
        await db.query(
          `UPDATE user_sessions
           SET last_seen_at = now(),
               expires_at = CASE
                 WHEN expires_at < now() + make_interval(days => $2::int) / 2
                 THEN now() + make_interval(days => $2::int)
                 ELSE expires_at END
           WHERE id = $1 AND last_seen_at < now() - interval '5 minutes'`,
          [row.session_id, row.ttl_days],
        )
      }
      next()
    } catch (err) {
      next(err)
    }
  }
}

export function requireSession(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) return next(new AppError('AUTH_REQUIRED', '请先进入游戏（缺少有效会话）'))
  next()
}

export function requireAccount(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) return next(new AppError('AUTH_REQUIRED', '请先登录'))
  if (req.auth.kind !== 'account') return next(new AppError('FORBIDDEN', '该操作需要已登录的账号'))
  next()
}

/** 作者后台守卫：角色取自会话用户，未登录 401、角色不符 403 */
export function requireAuthor(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) return next(new AppError('AUTH_REQUIRED', '请先登录作者账号'))
  if (req.auth.role !== 'author' && req.auth.role !== 'admin') {
    return next(new AppError('FORBIDDEN', '该操作需要作者权限'))
  }
  next()
}

/** 管理后台守卫：只放行 admin 角色（涉及金额、兑换码等敏感操作） */
export function requireAdmin(req: Request, _res: Response, next: NextFunction) {
  if (!req.auth) return next(new AppError('AUTH_REQUIRED', '请先登录管理员账号'))
  if (req.auth.role !== 'admin') {
    return next(new AppError('FORBIDDEN', '该操作需要管理员权限'))
  }
  next()
}

let lastPruneAt = 0

/**
 * 惰性清理（平台无定时任务）：由会话签发顺带触发，最多每分钟一次。
 * 只删已过期且留出 1 天缓冲的会话与令牌，以及 7 天前的幂等键。
 */
export async function pruneExpired(db: Database): Promise<void> {
  const now = Date.now()
  if (now - lastPruneAt < 60_000) return
  lastPruneAt = now
  // 逐条执行：部分驱动（含 PGlite）的参数化查询不支持一次发送多条语句
  await db.query("DELETE FROM user_sessions WHERE expires_at < now() - interval '1 day'")
  await db.query("DELETE FROM email_verification_tokens WHERE expires_at < now() - interval '1 day'")
  await db.query("DELETE FROM password_reset_tokens WHERE expires_at < now() - interval '1 day'")
  await db.query("DELETE FROM idempotency_keys WHERE created_at < now() - interval '7 days'")
}

/** 测试用：重置清理节流 */
export function resetPruneThrottle(): void {
  lastPruneAt = 0
}
