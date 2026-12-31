import { Router } from 'express'
import { z } from 'zod'
import { createRateLimiter, MINUTE, userKeyFactory } from '../../middleware/rateLimit'
import { requireAccount, requireAdmin, requireSession } from '../../middleware/session'
import type { AppDeps, AuthedRequest } from '../../types'
import { asyncRoute, noStore } from '../../utils/http'
import { getNotifyStatus, sendNotifyCampaign, setNotifySubscription } from './service'

const CampaignSchema = z
  .object({
    chapterCode: z.string().min(1).max(64).nullable().default(null),
    subject: z.string().min(2).max(120),
    body: z.string().min(2).max(2000),
  })
  .strict()

/** 章节更新邮件提醒：玩家订阅 / 退订 + 管理员群发 */
export function createNotifyRouter(deps: AppDeps): Router {
  const router = Router()
  const writeLimit = createRateLimiter(deps.config, {
    windowMs: MINUTE,
    max: 10,
    key: userKeyFactory(deps.config),
  })

  router.get(
    '/me/notify',
    requireSession,
    asyncRoute(async (req, res) => {
      noStore(res)
      const auth = (req as AuthedRequest).auth
      res.json(await deps.db.withTransaction((tx) => getNotifyStatus(tx, auth.userId)))
    }),
  )

  router.post(
    '/me/notify/subscribe',
    requireSession,
    requireAccount,
    writeLimit,
    asyncRoute(async (req, res) => {
      noStore(res)
      const auth = (req as AuthedRequest).auth
      res.json(await setNotifySubscription(deps.db, auth.userId, true))
    }),
  )

  router.post(
    '/me/notify/unsubscribe',
    requireSession,
    requireAccount,
    writeLimit,
    asyncRoute(async (req, res) => {
      noStore(res)
      const auth = (req as AuthedRequest).auth
      res.json(await setNotifySubscription(deps.db, auth.userId, false))
    }),
  )

  router.post(
    '/admin/notify',
    requireAdmin,
    asyncRoute(async (req, res) => {
      noStore(res)
      const auth = (req as AuthedRequest).auth
      const body = CampaignSchema.parse(req.body ?? {})
      const result = await sendNotifyCampaign(deps, { ...body, actorUserId: auth.userId })
      res.status(201).json(result)
    }),
  )

  return router
}
