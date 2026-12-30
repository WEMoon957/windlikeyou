import { Router } from 'express'
import type { Request, Response } from 'express'
import { AppError } from '../../errors'
import { requireIdempotencyKey } from '../../middleware/idempotency'
import { createRateLimiter, hashClientIp, ipKeyFactory, MINUTE } from '../../middleware/rateLimit'
import {
  clearSessionCookie,
  isSecureRequest,
  readSessionToken,
  requireSession,
  setSessionCookie,
} from '../../middleware/session'
import type { SessionMeta } from '../../middleware/session'
import { hashToken } from '../../utils/crypto'
import { asyncRoute, noStore } from '../../utils/http'
import type { AppDeps, AuthedRequest } from '../../types'
import {
  bindGuest,
  confirmPasswordReset,
  createGuest,
  login,
  logout,
  register,
  replayBindForRevokedSession,
  requestPasswordReset,
  sendVerificationCode,
  sessionDto,
} from './service'
import type { AuthResult } from './service'
import {
  BindSchema,
  LoginSchema,
  RegisterSchema,
  ResetConfirmSchema,
  ResetRequestSchema,
  SendCodeSchema,
} from './schemas'

const isUniqueViolation = (err: unknown): boolean =>
  typeof err === 'object' && err !== null && (err as { code?: string }).code === '23505'

export function createAuthRouter(deps: AppDeps): Router {
  const router = Router()
  // ZCode 游客预览设 isProduction=true，但无真实邮件通道；不能提供虚假的账号能力。
  if (deps.config.isProduction && deps.config.MAIL_PROVIDER === 'log') {
    router.use(['/auth/code', '/auth/register', '/auth/login', '/session/bind', '/auth/password-reset'], (_req, _res, next) => {
      next(new AppError('FORBIDDEN', '当前为临时游客预览，暂不支持邮箱账号操作'))
    })
  }
  const authLimit = createRateLimiter(deps.config, { windowMs: MINUTE, max: 10, key: ipKeyFactory(deps.config) })
  // 游客会话创建同样要限流：否则单个客户端可以无限制造游客主体
  const sessionLimit = createRateLimiter(deps.config, { windowMs: MINUTE, max: 60, key: ipKeyFactory(deps.config) })

  const metaOf = (req: Request): SessionMeta => ({
    userAgent: (req.header('user-agent') ?? '').slice(0, 200) || null,
    ipHash: hashClientIp(deps.config, req),
  })

  const applySession = (req: Request, res: Response, result: AuthResult) => {
    setSessionCookie(res, deps.config, result.token, result.ttlDays, isSecureRequest(req, deps.config))
    noStore(res)
    // 独立 API 备用方案：跨站场景浏览器可能拒收 Cookie，此时把令牌一并下发，前端改走 Bearer
    if (deps.config.SESSION_TOKEN_IN_BODY === '1') {
      res.json({ ...result.session, token: result.token })
      return
    }
    res.json(result.session)
  }

  // 取得或创建游客会话（对应 getSession）
  router.post(
    '/session',
    sessionLimit,
    asyncRoute(async (req, res) => {
      noStore(res)
      if (req.auth) {
        res.json(await sessionDto(deps.db, req.auth.userId))
        return
      }
      applySession(req, res, await createGuest(deps, metaOf(req)))
    }),
  )

  // 发送邮箱验证码（注册 / 绑定）
  router.post(
    '/auth/code',
    authLimit,
    asyncRoute(async (req, res) => {
      const input = SendCodeSchema.parse(req.body)
      await sendVerificationCode(deps, input)
      noStore(res)
      res.status(202).json({ sent: true, ttlMinutes: 15 })
    }),
  )

  router.post(
    '/auth/register',
    authLimit,
    asyncRoute(async (req, res) => {
      const input = RegisterSchema.parse(req.body)
      try {
        applySession(req, res, await register(deps, input, metaOf(req)))
      } catch (err) {
        if (isUniqueViolation(err)) throw new AppError('EMAIL_IN_USE', '该邮箱已注册，请直接登录')
        throw err
      }
    }),
  )

  router.post(
    '/auth/login',
    authLimit,
    asyncRoute(async (req, res) => {
      const input = LoginSchema.parse(req.body)
      applySession(req, res, await login(deps, input, metaOf(req)))
    }),
  )

  router.post(
    '/auth/logout',
    requireSession,
    asyncRoute(async (req, res) => {
      await logout(deps, (req as AuthedRequest).auth.sessionId)
      clearSessionCookie(res, deps.config, isSecureRequest(req, deps.config))
      noStore(res)
      res.status(204).end()
    }),
  )

  // 游客绑定账号（对应 bindAccount，由占位升级为真实实现）
  // 不使用 requireSession 中间件：绑定成功后旧游客会话立即撤销，响应丢失的客户端
  // 拿旧 token 以同键同请求体重试时，需要先识别“已撤销会话对应的已完成绑定”并幂等重放。
  router.post(
    '/session/bind',
    authLimit,
    asyncRoute(async (req, res) => {
      const auth = req.auth
      const input = BindSchema.parse(req.body)
      const key = requireIdempotencyKey(req)

      if (!auth) {
        const token = readSessionToken(req, deps.config.SESSION_COOKIE_NAME)
        if (!token) throw new AppError('AUTH_REQUIRED', '请先进入游戏（缺少有效会话）')
        const revoked = await deps.db.query<{ user_id: string }>(
          `SELECT s.user_id
           FROM user_sessions s
           JOIN users u ON u.id = s.user_id
           WHERE s.token_hash = $1 AND s.revoked_at IS NOT NULL
             AND u.kind = 'account' AND u.status = 'active'
           ORDER BY s.revoked_at DESC
           LIMIT 1`,
          [hashToken(token)],
        )
        const userId = revoked.rows[0]?.user_id
        if (!userId) throw new AppError('AUTH_REQUIRED', '请先进入游戏（缺少有效会话）')
        const value = await replayBindForRevokedSession(deps, { userId, ...input }, metaOf(req), key)
        res.setHeader('X-Idempotent-Replay', 'true')
        applySession(req, res, value)
        return
      }

      try {
        const { replay, value } = await bindGuest(
          deps,
          { guestUserId: auth.userId, sessionId: auth.sessionId, ...input },
          metaOf(req),
          key,
        )
        res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
        applySession(req, res, value)
      } catch (err) {
        if (isUniqueViolation(err)) {
          throw new AppError('EMAIL_IN_USE', '该邮箱已注册，请直接登录后迁移本机数据')
        }
        throw err
      }
    }),
  )

  router.post(
    '/auth/password-reset/request',
    authLimit,
    asyncRoute(async (req, res) => {
      const input = ResetRequestSchema.parse(req.body)
      await requestPasswordReset(deps, input)
      noStore(res)
      res.status(202).json({ accepted: true })
    }),
  )

  router.post(
    '/auth/password-reset/confirm',
    authLimit,
    asyncRoute(async (req, res) => {
      const input = ResetConfirmSchema.parse(req.body)
      await confirmPasswordReset(deps, input)
      noStore(res)
      res.json({ reset: true })
    }),
  )

  return router
}
