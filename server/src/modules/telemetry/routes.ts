import { Router } from 'express'
import { createRateLimiter, hashClientIp, ipKeyFactory, MINUTE } from '../../middleware/rateLimit'
import { requireAdmin } from '../../middleware/session'
import type { AppDeps } from '../../types'
import { asyncRoute, noStore } from '../../utils/http'
import { buildMetrics } from './metrics'
import { TelemetryBatchSchema } from './schemas'

/**
 * 埋点与运营指标。
 * - 上报接口匿名可写（游客也要能进漏斗），按 IP 限流；
 * - 指标接口只对管理员开放：营收数据不对作者或玩家可见。
 */
export function createTelemetryRouter(deps: AppDeps): Router {
  const router = Router()
  const ingestLimit = createRateLimiter(deps.config, {
    windowMs: MINUTE,
    max: 60,
    key: ipKeyFactory(deps.config),
  })

  router.post(
    '/telemetry',
    ingestLimit,
    asyncRoute(async (req, res) => {
      noStore(res)
      if (deps.config.TELEMETRY_ENABLED === '0') {
        res.status(202).json({ accepted: 0, disabled: true })
        return
      }
      const batch = TelemetryBatchSchema.parse(req.body ?? {})
      const visitorHash = hashClientIp(deps.config, req)
      const userId = req.auth?.userId ?? null

      await deps.db.withTransaction(async (tx) => {
        for (const event of batch.events) {
          const clientTs = event.ts ? new Date(event.ts) : null
          await tx.query(
            `INSERT INTO telemetry_events (visitor_hash, user_id, event_name, chapter_code, props, client_ts)
             VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
            [
              visitorHash,
              userId,
              event.name,
              event.chapterId ?? null,
              JSON.stringify(event.props ?? {}),
              clientTs && Number.isFinite(clientTs.getTime()) ? clientTs.toISOString() : null,
            ],
          )
        }
      })

      res.status(202).json({ accepted: batch.events.length, disabled: false })
    }),
  )

  // 指标含营收数据：只对管理员开放（/admin/* 路径语义与兑换码接口一致）
  router.get(
    '/admin/metrics',
    requireAdmin,
    asyncRoute(async (req, res) => {
      noStore(res)
      const days = Number(req.query.days ?? 7)
      res.json(await buildMetrics(deps.db, Number.isFinite(days) ? days : 7))
    }),
  )

  return router
}
