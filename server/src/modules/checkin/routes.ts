import { Router } from 'express'
import { requireIdempotencyKey } from '../../middleware/idempotency'
import { createRateLimiter, MINUTE, userKeyFactory } from '../../middleware/rateLimit'
import { requireSession } from '../../middleware/session'
import type { AppDeps, AuthedRequest } from '../../types'
import { asyncRoute, noStore } from '../../utils/http'
import { checkin, getCheckinStatus } from './service'

/**
 * 每日签到：留存钩子，奖励直接进入技能升级资源（心得）。
 * 守卫按路由挂载（本 router 挂在 /api/game 根路径下，router.use 会误伤其他公开接口）。
 */
export function createCheckinRouter(deps: AppDeps): Router {
  const router = Router()
  const writeLimit = createRateLimiter(deps.config, {
    windowMs: MINUTE,
    max: 10,
    key: userKeyFactory(deps.config),
  })

  router.get(
    '/me/checkin',
    requireSession,
    asyncRoute(async (req, res) => {
      noStore(res)
      const auth = (req as AuthedRequest).auth
      res.json(await deps.db.withTransaction((tx) => getCheckinStatus(tx, auth.userId)))
    }),
  )

  router.post(
    '/me/checkin',
    requireSession,
    writeLimit,
    asyncRoute(async (req, res) => {
      noStore(res)
      const auth = (req as AuthedRequest).auth
      const key = requireIdempotencyKey(req)
      const { replay, value } = await checkin(deps.db, auth.userId, key)
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  return router
}
