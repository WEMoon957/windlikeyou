import { Router } from 'express'
import type { AppDeps } from '../../types'
import { notFound } from '../../errors'
import { asyncRoute, sendCacheable } from '../../utils/http'
import { getHistoricalEvent, listHistoricalEvents } from './repository'

/** 历史大事件只读接口：匿名可访问，只返回已发布条目；不提供任何写接口 */
export function createHistoryRouter(deps: AppDeps): Router {
  const router = Router()

  router.get(
    '/events',
    asyncRoute(async (req, res) => sendCacheable(req, res, await listHistoricalEvents(deps.db))),
  )

  router.get(
    '/events/:id',
    asyncRoute(async (req, res) => {
      const event = await getHistoricalEvent(deps.db, req.params.id)
      if (!event) throw notFound('历史事件不存在')
      sendCacheable(req, res, event)
    }),
  )

  return router
}
