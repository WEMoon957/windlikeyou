import { Router } from 'express'
import { z } from 'zod'
import { requireIdempotencyKey } from '../../middleware/idempotency'
import { createRateLimiter, MINUTE, userKeyFactory } from '../../middleware/rateLimit'
import { requireSession } from '../../middleware/session'
import type { AppDeps, AuthedRequest } from '../../types'
import { asyncRoute, noStore } from '../../utils/http'
import { MigrationCommitSchema, MigrationPayloadSchema } from './schemas'
import { commitMigration, getMigration, previewMigration } from './service'

/** 本地数据迁移：预览（不写库）→ 提交（单事务）→ 查询状态 */
export function createMigrationRouter(deps: AppDeps): Router {
  const router = Router()
  const writeLimit = createRateLimiter(deps.config, {
    windowMs: MINUTE,
    max: 60,
    key: userKeyFactory(deps.config),
  })

  router.use(requireSession)
  router.use((_req, res, next) => {
    noStore(res)
    next()
  })

  router.post(
    '/me/migration/preview',
    writeLimit,
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const payload = MigrationPayloadSchema.parse(req.body)
      res.json(await previewMigration(deps.db, auth.userId, payload))
    }),
  )

  router.post(
    '/me/migration/commit',
    writeLimit,
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const input = MigrationCommitSchema.parse(req.body)
      const key = requireIdempotencyKey(req)
      const { replay, value } = await commitMigration(deps.db, auth.userId, key, input)
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  router.get(
    '/me/migration/:id',
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const id = z.string().min(1).max(64).parse(req.params.id)
      res.json(await getMigration(deps.db, auth.userId, id))
    }),
  )

  return router
}
