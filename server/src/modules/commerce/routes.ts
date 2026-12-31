import { Router } from 'express'
import { AppError } from '../../errors'
import { requireIdempotencyKey } from '../../middleware/idempotency'
import { createRateLimiter, ipKeyFactory, MINUTE, userKeyFactory } from '../../middleware/rateLimit'
import { requireAdmin, requireSession } from '../../middleware/session'
import type { AppDeps, AuthedRequest } from '../../types'
import { asyncRoute, noStore, sendCacheable } from '../../utils/http'
import { writeAuditLog } from '../admin/audit'
import {
  createOrder,
  createRedeemCodes,
  getCatalog,
  getEntitlements,
  listOrders,
  mockPayOrder,
  redeemCode,
} from './service'
import {
  CreateOrderSchema,
  CreateRedeemCodesSchema,
  MockPaySchema,
  OrderIdParamSchema,
  RedeemSchema,
} from './schemas'

/**
 * 商业化接口。
 * - 商品目录公开可读（匿名也能看到价格与「支付未接入」状态）；
 * - 下单 / 兑换 / 模拟支付需要会话，金额一律取服务端商品目录；
 * - 兑换码生成仅管理员，且写入审计日志。
 */
export function createCommerceRouter(deps: AppDeps): Router {
  const router = Router()
  const writeLimit = createRateLimiter(deps.config, {
    windowMs: MINUTE,
    max: 20,
    key: userKeyFactory(deps.config),
  })
  const readLimit = createRateLimiter(deps.config, {
    windowMs: MINUTE,
    max: 120,
    key: userKeyFactory(deps.config),
  })
  const catalogLimit = createRateLimiter(deps.config, {
    windowMs: MINUTE,
    max: 120,
    key: ipKeyFactory(deps.config),
  })

  router.get(
    '/commerce/catalog',
    catalogLimit,
    asyncRoute(async (req, res) => {
      const catalog = await getCatalog(deps.db, deps.config)
      // 带会话时不进公共缓存：沙盒与支付状态可能因人而异
      if (req.auth) {
        noStore(res)
        res.json(catalog)
        return
      }
      sendCacheable(req, res, catalog, 30)
    }),
  )

  router.get(
    '/me/entitlements',
    requireSession,
    readLimit,
    asyncRoute(async (req, res) => {
      noStore(res)
      const auth = (req as AuthedRequest).auth
      res.json(await deps.db.withTransaction((tx) => getEntitlements(tx, auth.userId)))
    }),
  )

  router.get(
    '/me/orders',
    requireSession,
    readLimit,
    asyncRoute(async (req, res) => {
      noStore(res)
      const auth = (req as AuthedRequest).auth
      const limit = Number(req.query.limit ?? 20)
      res.json({ orders: await listOrders(deps.db, auth.userId, Number.isFinite(limit) ? limit : 20) })
    }),
  )

  router.post(
    '/me/orders',
    requireSession,
    writeLimit,
    asyncRoute(async (req, res) => {
      noStore(res)
      const auth = (req as AuthedRequest).auth
      const body = CreateOrderSchema.parse(req.body ?? {})
      const key = requireIdempotencyKey(req)
      const { replay, value } = await createOrder(deps.db, deps.config, auth.userId, key, body.productCode)
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.status(replay ? 200 : 201).json(value)
    }),
  )

  // 沙盒模拟支付：非沙盒模式下服务端直接拒绝（与生产启动校验双保险）
  router.post(
    '/me/orders/:id/mock-pay',
    requireSession,
    writeLimit,
    asyncRoute(async (req, res) => {
      noStore(res)
      const auth = (req as AuthedRequest).auth
      const orderId = OrderIdParamSchema.parse(req.params.id)
      MockPaySchema.parse(req.body ?? {})
      if (deps.config.COMMERCE_SANDBOX !== '1') {
        throw new AppError('PAYMENT_UNAVAILABLE', '模拟支付仅在沙盒模式下可用')
      }
      const result = await mockPayOrder(deps.db, deps.config, auth.userId, orderId)
      res.json(result)
    }),
  )

  router.post(
    '/me/redeem',
    requireSession,
    writeLimit,
    asyncRoute(async (req, res) => {
      noStore(res)
      const auth = (req as AuthedRequest).auth
      const body = RedeemSchema.parse(req.body ?? {})
      const key = requireIdempotencyKey(req)
      const { replay, value } = await redeemCode(deps.db, auth.userId, key, body.code)
      res.setHeader('X-Idempotent-Replay', replay ? 'true' : 'false')
      res.json(value)
    }),
  )

  router.post(
    '/admin/redeem-codes',
    requireAdmin,
    asyncRoute(async (req, res) => {
      noStore(res)
      const auth = (req as AuthedRequest).auth
      const body = CreateRedeemCodesSchema.parse(req.body ?? {})
      const created = await createRedeemCodes(deps.db, { ...body, actorUserId: auth.userId })
      await deps.db.withTransaction((tx) =>
        writeAuditLog(tx, {
          actorUserId: auth.userId,
          action: 'create_redeem_code',
          entityType: 'redeem_code',
          entityId: body.productCode,
          after: { productCode: body.productCode, count: body.count, maxUses: body.maxUses },
        }),
      )
      res.status(201).json(created)
    }),
  )

  return router
}
