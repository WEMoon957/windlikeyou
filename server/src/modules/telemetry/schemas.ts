import { z } from 'zod'

const PropValue = z.union([z.string().max(200), z.number().refine((n) => Number.isFinite(n)), z.boolean()])

/** 键名黑名单：埋点只描述行为，不允许携带任何可识别个人的字段 */
const FORBIDDEN_PROP_KEY = /^(e?mail|phone|tel|mobile|token|password|secret|user_?id|guest_?id|account_?id|session_?id|ip)$/i

const MAX_PROP_KEYS = 20

const PropsSchema = z
  .record(z.string().max(40), PropValue)
  .refine((props) => Object.keys(props).length <= MAX_PROP_KEYS, { message: `属性最多 ${MAX_PROP_KEYS} 个` })
  .refine((props) => Object.keys(props).every((key) => !FORBIDDEN_PROP_KEY.test(key)), {
    message: '属性键名不得包含邮箱、手机号、令牌或身份字段',
  })

/**
 * 单条埋点：只允许标量属性，不接受嵌套对象。
 * 身份字段（userId / guestId 等）由站点中间件统一拒绝，这里再守一层「只收标量」。
 */
export const TelemetryEventSchema = z
  .object({
    name: z.string().regex(/^[a-z][a-z0-9_]{1,63}$/),
    ts: z.string().max(40).optional(),
    chapterId: z.string().max(64).optional(),
    props: PropsSchema.optional(),
  })
  .strict()

export const TelemetryBatchSchema = z
  .object({
    events: z.array(TelemetryEventSchema).min(1).max(50),
  })
  .strict()

export type TelemetryEventInput = z.infer<typeof TelemetryEventSchema>
