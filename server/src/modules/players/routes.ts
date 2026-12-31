import { Router } from 'express'
import type { Request } from 'express'
import { z } from 'zod'
import { requireIdempotencyKey } from '../../middleware/idempotency'
import { createRateLimiter, hashClientIp, MINUTE, userKeyFactory } from '../../middleware/rateLimit'
import {
  clearSessionCookie,
  isSecureRequest,
  requireSession,
  setSessionCookie,
} from '../../middleware/session'
import type { SessionMeta } from '../../middleware/session'
import type { AppDeps, AuthedRequest } from '../../types'
import { asyncRoute, noStore } from '../../utils/http'
import { advance, listNodes } from '../advance/service'
import { listMyResources, listMySkills, upgradeSkill } from '../skills/service'
import { SkillCodeParamSchema, UpgradeSkillBodySchema } from '../skills/schemas'
import {
  deleteSave,
  getProfile,
  listMyClues,
  listMyEndings,
  listRelationships,
  listSaves,
  loadSave,
  resetAll,
  writeSave,
} from './service'

const SlotParamSchema = z.coerce.number().int().min(1).max(3)

const SaveBodySchema = z
  .object({
    name: z.string().max(40).optional(),
    overwrite: z.boolean().optional(),
  })
  .strict()

const EmptyBodySchema = z.object({}).strict()

const ResetBodySchema = z
  .object({
    password: z.string().min(1).max(128).optional(),
  })
  .strict()

/** 客户端只提交「当前节点 + 动作」；任何状态字段都会因 strict 校验被拒绝 */
const AdvanceSchema = z
  .object({
    chapterId: z.string().min(1).max(64),
    chapterVersion: z.number().int().min(1),
    nodeId: z.string().min(1).max(64),
    action: z
      .object({
        type: z.enum(['choice', 'continue', 'interact']),
        targetId: z.string().min(1).max(64).optional(),
      })
      .strict(),
  })
  .strict()

/** 玩家状态接口：全部需要会话，user_id 只从会话注入 */
export function createPlayersRouter(deps: AppDeps): Router {
  const router = Router()
  const writeLimit = createRateLimiter(deps.config, {
    windowMs: MINUTE,
    max: 60,
    key: userKeyFactory(deps.config),
  })

  const metaOf = (req: Request): SessionMeta => ({
    userAgent: (req.header('user-agent') ?? '').slice(0, 200) || null,
    ipHash: hashClientIp(deps.config, req),
  })

  router.use(requireSession)
  router.use((_req, res, next) => {
    noStore(res)
    next()
  })

  router.get(
    '/me/profile',
    asyncRoute(async (req, res) => {
      res.json(await getProfile(deps.db, (req as AuthedRequest).auth.userId))
    }),
  )

  router.get(
    '/me/relationships',
    asyncRoute(async (req, res) => {
      res.json(await listRelationships(deps.db, (req as AuthedRequest).auth.userId))
    }),
  )

  router.get(
    '/me/clues',
    asyncRoute(async (req, res) => {
      res.json({ clueIds: await listMyClues(deps.db, (req as AuthedRequest).auth.userId) })
    }),
  )

  router.get(
    '/me/endings',
    asyncRoute(async (req, res) => {
      res.json({ endingIds: await listMyEndings(deps.db, (req as AuthedRequest).auth.userId) })
    }),
  )

  router.get(
    '/me/saves',
    asyncRoute(async (req, res) => {
      res.json(await listSaves(deps.db, (req as AuthedRequest).auth.userId))
    }),
  )

  // 玩家技能：已获得的技能与有效数值
  router.get(
    '/me/skills',
    asyncRoute(async (req, res) => {
      res.json(await listMySkills(deps.db, (req as AuthedRequest).auth.userId))
    }),
  )

  // 升级资源余额
  router.get(
    '/me/resources',
    asyncRoute(async (req, res) => {
      res.json(await listMyResources(deps.db, (req as AuthedRequest).auth.userId))
    }),
  )

  // 升级技能：幂等键 + 服务端行锁，客户端不传等级与费用
  router.post(
    '/me/skills/:code/upgrade',
    writeLimit,
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const code = SkillCodeParamSchema.parse(req.params.code)
      UpgradeSkillBodySchema.parse(req.body ?? {})
      const key = requireIdempotencyKey(req)
      const { replay, value } = await upgradeSkill(deps.db, auth.userId, key, code)
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  router.put(
    '/me/saves/:slot',
    writeLimit,
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const slot = SlotParamSchema.parse(req.params.slot)
      const body = SaveBodySchema.parse(req.body ?? {})
      const key = requireIdempotencyKey(req)
      const { replay, value } = await writeSave(deps.db, auth.userId, key, { slot, ...body })
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  router.post(
    '/me/saves/:slot/load',
    writeLimit,
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const slot = SlotParamSchema.parse(req.params.slot)
      EmptyBodySchema.parse(req.body ?? {})
      const key = requireIdempotencyKey(req)
      const { replay, value } = await loadSave(deps.db, auth.userId, key, slot)
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  router.delete(
    '/me/saves/:slot',
    writeLimit,
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const slot = SlotParamSchema.parse(req.params.slot)
      const key = requireIdempotencyKey(req)
      const { replay, value } = await deleteSave(deps.db, auth.userId, key, slot)
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  // 注销并清除当前主体数据
  router.delete(
    '/me',
    writeLimit,
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const body = ResetBodySchema.parse(req.body ?? {})
      const result = await resetAll(deps, auth, body, metaOf(req))
      if (!result) {
        clearSessionCookie(res, deps.config, isSecureRequest(req, deps.config))
        res.status(204).end()
        return
      }
      setSessionCookie(res, deps.config, result.token, result.ttlDays, isSecureRequest(req, deps.config))
      res.json(result.session)
    }),
  )

  // 会话推进（核心可信接口）
  router.post(
    '/me/advance',
    writeLimit,
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const input = AdvanceSchema.parse(req.body)
      const key = requireIdempotencyKey(req)
      const { replay, value } = await advance(deps.db, auth.userId, key, input, {
        sandbox: deps.config.COMMERCE_SANDBOX === '1',
      })
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  router.get(
    '/chapters/:id/nodes',
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const chapterId = z.string().min(1).max(64).parse(req.params.id)
      res.json(
        await listNodes(deps.db, auth.userId, chapterId, { sandbox: deps.config.COMMERCE_SANDBOX === '1' }),
      )
    }),
  )

  return router
}
