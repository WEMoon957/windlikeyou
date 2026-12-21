import type { NextFunction, Request, Response } from 'express'
import type { Config } from '../config'
import { AppError } from '../errors'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * CSRF 防护（配合 SameSite=Lax Cookie）：
 * - 写请求若带 Origin，必须是同源或在白名单内；
 * - 浏览器标注 Sec-Fetch-Site: cross-site 的写请求一律拒绝。
 */
export function originGuard(config: Config) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (SAFE_METHODS.has(req.method)) return next()

    const fetchSite = req.header('sec-fetch-site')
    if (fetchSite === 'cross-site') {
      return next(new AppError('FORBIDDEN', '拒绝跨站请求'))
    }

    const origin = req.header('origin')
    if (!origin) return next()

    let originHost: string
    try {
      originHost = new URL(origin).host
    } catch {
      return next(new AppError('FORBIDDEN', '请求来源无效'))
    }

    const host = req.header('host')
    if (originHost === host) return next()
    if (config.allowedOrigins.includes(origin)) return next()
    return next(new AppError('FORBIDDEN', '请求来源不在允许列表内'))
  }
}

/** 身份字段黑名单：出现即拒绝（user_id 只能由会话注入） */
const FORBIDDEN_IDENTITY_KEYS = new Set([
  'user_id',
  'userId',
  'guest_id',
  'guestId',
  'account_id',
  'accountId',
  'role',
  'isAdmin',
  'is_admin',
])

const findForbiddenKey = (value: unknown, depth = 0): string | null => {
  if (depth > 4 || !value || typeof value !== 'object') return null
  if (Array.isArray(value)) {
    for (const item of value) {
      const hit = findForbiddenKey(item, depth + 1)
      if (hit) return hit
    }
    return null
  }
  for (const [key, v] of Object.entries(value as Record<string, unknown>)) {
    if (FORBIDDEN_IDENTITY_KEYS.has(key)) return key
    const hit = findForbiddenKey(v, depth + 1)
    if (hit) return hit
  }
  return null
}

/**
 * 第二道防线：即使某个 schema 忘了 strict，也拒绝任何携带身份字段的请求。
 * 迁移接口的 sourceGuestId 是本地数据来源标识，不是身份字段，不在黑名单内。
 */
export function rejectIdentityFields(req: Request, _res: Response, next: NextFunction) {
  const hit = findForbiddenKey(req.body) ?? findForbiddenKey(req.query)
  if (hit) {
    return next(
      new AppError('VALIDATION_FAILED', `请求不得携带身份字段：${hit}`, { field: hit }),
    )
  }
  next()
}
