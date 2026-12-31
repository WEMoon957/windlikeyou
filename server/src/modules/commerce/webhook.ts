import { createHmac } from 'node:crypto'
import type { Request, Response } from 'express'
import type { AppDeps } from '../../types'
import { AppError } from '../../errors'
import { sha256, safeEqual } from '../../utils/crypto'
import { PaymentEventSchema } from './schemas'
import { refundFromWebhook, settleFromWebhook } from './service'

/**
 * 支付回调。
 *
 * 必须挂在 express.json() / originGuard / rejectIdentityFields 之前：
 * - 签名是对原始字节串做的，先解析再序列化会破坏签名；
 * - 回调来自支付服务方，不是浏览器同源请求，不适用站点的 CSRF 规则。
 *
 * 验签：HMAC-SHA256(secret, "{timestamp}.{rawBody}")，请求头
 * x-payment-timestamp（Unix 秒）与 x-payment-signature（hex）。
 */
export function createPaymentWebhookHandler(deps: AppDeps) {
  return async (req: Request, res: Response): Promise<void> => {
    try {
      const secret = deps.config.PAYMENT_WEBHOOK_SECRET
      if (deps.config.PAYMENT_PROVIDER !== 'webhook' || !secret) {
        throw new AppError('PAYMENT_UNAVAILABLE', '支付回调未启用')
      }

      const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : ''
      const timestamp = req.header('x-payment-timestamp') ?? ''
      const signature = (req.header('x-payment-signature') ?? '').replace(/^sha256=/, '')
      if (!raw || !timestamp || !signature) {
        throw new AppError('PAYMENT_SIGNATURE_INVALID', '回调缺少签名或时间戳')
      }

      const ts = Number(timestamp)
      const tolerance = deps.config.PAYMENT_WEBHOOK_TOLERANCE_SECONDS
      if (!Number.isFinite(ts) || Math.abs(Date.now() / 1000 - ts) > tolerance) {
        throw new AppError('PAYMENT_SIGNATURE_INVALID', '回调时间戳超出容忍窗口')
      }

      const expected = createHmac('sha256', secret).update(`${timestamp}.${raw}`, 'utf8').digest('hex')
      if (!safeEqual(signature, expected)) {
        throw new AppError('PAYMENT_SIGNATURE_INVALID', '回调签名校验失败')
      }

      let parsed: unknown
      try {
        parsed = JSON.parse(raw)
      } catch {
        throw new AppError('VALIDATION_FAILED', '回调不是合法的 JSON')
      }
      const event = PaymentEventSchema.parse(parsed)
      const payloadHash = sha256(raw)

      if (event.type === 'payment.succeeded') {
        if (event.amountCents === undefined || event.currency === undefined) {
          throw new AppError('VALIDATION_FAILED', '入账回调必须携带金额与币种')
        }
        const { replayed, result: settled } = await settleFromWebhook(deps.db, {
          provider: 'webhook',
          eventId: event.eventId,
          orderId: event.orderId,
          amountCents: event.amountCents,
          currency: event.currency,
          providerRef: event.providerRef ?? null,
          payloadHash,
        })
        deps.logger.info({
          msg: 'payment settled',
          orderId: event.orderId,
          replayed,
          alreadyPaid: settled.alreadyPaid,
        })
        res.json({ received: true, replayed, status: settled.order.status })
        return
      }

      const refunded = await refundFromWebhook(deps.db, {
        provider: 'webhook',
        eventId: event.eventId,
        orderId: event.orderId,
        payloadHash,
      })
      deps.logger.info({ msg: 'payment refunded', orderId: event.orderId, replayed: refunded.replayed })
      res.json({ received: true, replayed: refunded.replayed, status: 'cancelled' })
    } catch (err) {
      const appError =
        err instanceof AppError
          ? err
          : new AppError('VALIDATION_FAILED', err instanceof Error ? err.message : '回调处理失败')
      deps.logger.warn({ msg: 'payment webhook rejected', code: appError.code })
      res.status(appError.status).json({
        error: { code: appError.code, message: appError.message, retryable: appError.retryable },
      })
    }
  }
}
