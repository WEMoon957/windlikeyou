import { Router } from 'express'
import type { Request, Response } from 'express'
import { AppError } from '../../errors'
import { requireIdempotencyKey } from '../../middleware/idempotency'
import { createRateLimiter, hashClientIp, ipKeyFactory, MINUTE } from '../../middleware/rateLimit'
import {
  clearSessionCookie,
  isSecureRequest,
  requireSession,
  setSessionCookie,
} from '../../middleware/session'
import type { SessionMeta } from '../../middleware/session'
import { asyncRoute, noStore } from '../../utils/http'
import type { AppDeps, AuthedRequest } from '../../types'
import {
  bindGuest,
  confirmPasswordReset,
  createGuest,
  login,
  logout,
  register,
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
  const authLimit = createRateLimiter(deps.config, { windowMs: MINUTE, max: 10, key: ipKeyFactory(deps.config) })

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
  router.post(
    '/session/bind',
    requireSession,
    authLimit,
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const input = BindSchema.parse(req.body)
      const key = requireIdempotencyKey(req)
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
