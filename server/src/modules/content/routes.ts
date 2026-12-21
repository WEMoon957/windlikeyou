import { Router } from 'express'
import type { AppDeps } from '../../types'
import { asyncRoute, sendCacheable } from '../../utils/http'
import {
  contentVersion,
  listChapters,
  listCharacters,
  listClues,
  listEndings,
  listPendingPlaceholders,
  listScenes,
} from './repository'

/** 内容只读接口：匿名可访问，只返回已发布内容 */
export function createContentRouter(deps: AppDeps): Router {
  const router = Router()

  router.get(
    '/chapters',
    asyncRoute(async (req, res) => sendCacheable(req, res, await listChapters(deps.db))),
  )
  router.get(
    '/scenes',
    asyncRoute(async (req, res) => sendCacheable(req, res, await listScenes(deps.db))),
  )
  router.get(
    '/characters',
    asyncRoute(async (req, res) => sendCacheable(req, res, await listCharacters(deps.db))),
  )
  router.get(
    '/clues',
    asyncRoute(async (req, res) => sendCacheable(req, res, await listClues(deps.db))),
  )
  router.get(
    '/endings',
    asyncRoute(async (req, res) => sendCacheable(req, res, await listEndings(deps.db))),
  )
  router.get(
    '/pending-placeholders',
    asyncRoute(async (req, res) => sendCacheable(req, res, await listPendingPlaceholders(deps.db))),
  )
  router.get(
    '/content/version',
    asyncRoute(async (req, res) => {
      const version = await contentVersion(deps.db)
      sendCacheable(req, res, { version }, 30)
    }),
  )

  return router
}
