import { Router } from 'express'
import type { AppDeps, AuthedRequest } from '../../types'
import { requireIdempotencyKey, withIdempotency } from '../../middleware/idempotency'
import { hashClientIp } from '../../middleware/rateLimit'
import { requireAuthor } from '../../middleware/session'
import { asyncRoute, noStore } from '../../utils/http'
import { writeAuditLog } from '../admin/audit'
import type { AuditAction } from '../admin/audit'
import {
  changeAssetStatus,
  findAssetReferences,
  findMissingAssets,
  findUnusedAssets,
  getAssetByCode,
  registerAsset,
  replaceAssetImage,
} from './repository'
import type { AssetStatus } from './repository'
import { AssetIdParamSchema, AssetStatusBodySchema, RegisterAssetSchema, ReplaceAssetSchema } from './schemas'

const AUDIT_ACTION_BY_STATUS: Record<AssetStatus, AuditAction> = {
  draft: 'create',
  review: 'review',
  approved: 'review',
  published: 'publish',
  archived: 'retire',
}

/** 作者资产后台：角色守卫 + 幂等键 + 审计日志 */
export function createAuthorAssetsRouter(deps: AppDeps): Router {
  const router = Router()
  router.use(requireAuthor)
  router.use((_req, res, next) => {
    noStore(res)
    next()
  })

  router.get(
    '/unused',
    asyncRoute(async (_req, res) => {
      res.json({ assets: await findUnusedAssets(deps.db) })
    }),
  )

  router.get(
    '/missing',
    asyncRoute(async (_req, res) => {
      res.json(await findMissingAssets(deps.db, deps.config.ASSETS_DIR))
    }),
  )

  router.post(
    '/',
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const input = RegisterAssetSchema.parse(req.body)
      const key = requireIdempotencyKey(req)
      const requestIp = hashClientIp(deps.config, req)
      const { replay, value } = await withIdempotency(deps.db, {
        userId: auth.userId,
        key,
        endpoint: 'POST /api/game/author/assets',
        request: input,
        handler: async (tx) => {
          const asset = await registerAsset(tx, input, auth.userId)
          await writeAuditLog(tx, {
            actorUserId: auth.userId,
            action: 'create',
            entityType: 'asset',
            entityId: asset.assetId,
            after: asset,
            requestIp,
          })
          return asset
        },
      })
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.status(201).json(value)
    }),
  )

  router.put(
    '/:assetId',
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const assetId = AssetIdParamSchema.parse(req.params.assetId)
      const input = ReplaceAssetSchema.parse(req.body)
      const key = requireIdempotencyKey(req)
      const requestIp = hashClientIp(deps.config, req)
      const { replay, value } = await withIdempotency(deps.db, {
        userId: auth.userId,
        key,
        endpoint: 'PUT /api/game/author/assets/:assetId',
        request: { assetId, ...input },
        handler: async (tx) => {
          const before = await getAssetByCode(tx, assetId)
          const asset = await replaceAssetImage(tx, assetId, input, auth.userId)
          await writeAuditLog(tx, {
            actorUserId: auth.userId,
            action: 'update',
            entityType: 'asset',
            entityId: asset.assetId,
            before,
            after: asset,
            requestIp,
          })
          return asset
        },
      })
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  router.post(
    '/:assetId/status',
    asyncRoute(async (req, res) => {
      const auth = (req as AuthedRequest).auth
      const assetId = AssetIdParamSchema.parse(req.params.assetId)
      const body = AssetStatusBodySchema.parse(req.body)
      const key = requireIdempotencyKey(req)
      const requestIp = hashClientIp(deps.config, req)
      const { replay, value } = await withIdempotency(deps.db, {
        userId: auth.userId,
        key,
        endpoint: 'POST /api/game/author/assets/:assetId/status',
        request: { assetId, status: body.status },
        handler: async (tx) => {
          const before = await getAssetByCode(tx, assetId)
          const asset = await changeAssetStatus(tx, assetId, body.status)
          await writeAuditLog(tx, {
            actorUserId: auth.userId,
            action: AUDIT_ACTION_BY_STATUS[body.status],
            entityType: 'asset',
            entityId: asset.assetId,
            before,
            after: asset,
            requestIp,
          })
          return asset
        },
      })
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  router.get(
    '/:assetId/references',
    asyncRoute(async (req, res) => {
      const assetId = AssetIdParamSchema.parse(req.params.assetId)
      const references = await findAssetReferences(deps.db, assetId)
      const asset = await getAssetByCode(deps.db, assetId)
      res.json({ assetId, registered: !!asset, references })
    }),
  )

  return router
}
