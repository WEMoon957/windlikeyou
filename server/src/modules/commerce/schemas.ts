import { z } from 'zod'

export const CreateOrderSchema = z
  .object({
    productCode: z.string().min(3).max(64),
  })
  .strict()

export const RedeemSchema = z
  .object({
    code: z.string().min(6).max(64),
  })
  .strict()

export const OrderIdParamSchema = z.string().uuid()

export const MockPaySchema = z.object({}).strict()

export const CreateRedeemCodesSchema = z
  .object({
    productCode: z.string().min(3).max(64),
    count: z.number().int().min(1).max(50).default(1),
    maxUses: z.number().int().min(1).max(1000).default(1),
    expiresInDays: z.number().int().min(1).max(3650).nullable().default(null),
    note: z.string().max(120).nullable().default(null),
  })
  .strict()

/** 支付回调事件：只接受入账与退款两类 */
export const PaymentEventSchema = z
  .object({
    eventId: z.string().min(4).max(128),
    type: z.enum(['payment.succeeded', 'payment.refunded']),
    orderId: z.string().uuid(),
    amountCents: z.number().int().min(0).optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).optional(),
    providerRef: z.string().min(1).max(128).nullable().optional(),
  })
  .strict()
