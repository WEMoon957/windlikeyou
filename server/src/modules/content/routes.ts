import { Router } from 'express'
import type { AppDeps } from '../../types'
import { asyncRoute, noStore, sendCacheable } from '../../utils/http'
import { listPublicAssets } from '../assets/repository'
import { listSkills } from '../skills/service'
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
    asyncRoute(async (req, res) => {
      const chapters = await listChapters(deps.db, {
        userId: req.auth?.userId,
        sandbox: deps.config.COMMERCE_SANDBOX === '1',
      })
      // unlocked 因人而异：带会话的响应不能进公共缓存
      if (req.auth) {
        noStore(res)
        res.json(chapters)
        return
      }
      sendCacheable(req, res, chapters)
    }),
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
  // 技能目录：已发布技能与等级曲线（公开内容，匿名可访问）
  router.get(
    '/skills',
    asyncRoute(async (req, res) => sendCacheable(req, res, await listSkills(deps.db))),
  )
  router.get(
    '/pending-placeholders',
    asyncRoute(async (req, res) => sendCacheable(req, res, await listPendingPlaceholders(deps.db))),
  )
  // 可用图片资产清单：只返回 approved / published
  router.get(
    '/assets',
    asyncRoute(async (req, res) => sendCacheable(req, res, await listPublicAssets(deps.db))),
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
