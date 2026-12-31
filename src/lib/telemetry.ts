/**
 * 埋点：把关键行为（看页面、开始/完成章节、看到付费墙、发起支付、支付成功、签到）批量上报给服务端。
 *
 * 约束：
 * - 只发事件名与标量属性，**绝不发送任何身份字段**（userId / guestId / email 等）——
 *   服务端会直接拒绝携带身份字段的请求体，身份只由服务端从会话注入；
 * - 失败不影响主流程：上报异常只丢事件，不抛错、不阻塞界面；
 * - 连续失败会自动停发（本地模式没有后端时尤其重要），避免每次点击都发一次失败请求。
 */
export type TelemetryProps = Record<string, string | number | boolean>

export interface TelemetryEvent {
  name: string
  ts: string
  chapterId?: string
  props?: TelemetryProps
}

export interface TelemetryOptions {
  /** 上报地址；默认同源 /api/game/telemetry */
  endpoint?: string
  /** 是否启用；默认读 VITE_TELEMETRY_ENABLED（设为 0 关闭） */
  enabled?: boolean
  /** 攒够多少条立即上报 */
  batchSize?: number
  /** 最长间隔多久上报一次 */
  flushIntervalMs?: number
  /** 内存里最多保留多少条（上报失败时丢弃最旧的） */
  maxBuffer?: number
  /** 连续失败多少次后停止上报 */
  maxFailures?: number
  /** 自定义发送实现（测试注入） */
  transport?: (endpoint: string, body: string) => Promise<void>
  /** 时钟（测试注入） */
  now?: () => Date
}

/** 漏斗事件名：与服务端 server/src/modules/telemetry/metrics.ts 的漏斗口径一一对应 */
export const TELEMETRY_EVENTS = {
  pageView: 'page_view',
  chapterStart: 'chapter_start',
  chapterComplete: 'chapter_complete',
  endingUnlocked: 'ending_unlocked',
  paywallImpression: 'paywall_impression',
  paywallClick: 'paywall_click',
  checkoutStart: 'checkout_start',
  purchaseSuccess: 'purchase_success',
  redeemSuccess: 'redeem_success',
  checkin: 'checkin',
  skillUpgrade: 'skill_upgrade',
  share: 'share',
} as const

const NAME_PATTERN = /^[a-z][a-z0-9_]{1,63}$/

const defaultTransport = async (endpoint: string, body: string): Promise<void> => {
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    keepalive: true,
  })
  if (!res.ok) throw new Error(`telemetry ${res.status}`)
}

export interface Telemetry {
  track(name: string, props?: TelemetryProps, chapterId?: string): void
  /** 立即上报队列里的事件；失败不抛错 */
  flush(): Promise<void>
  /** 队列里的事件（调试与测试用） */
  pending(): TelemetryEvent[]
  /** 是否仍在尝试上报（连续失败超限后为 false） */
  active(): boolean
}

export function createTelemetry(options: TelemetryOptions = {}): Telemetry {
  const endpoint = options.endpoint ?? '/api/game/telemetry'
  const enabled = options.enabled ?? true
  const batchSize = options.batchSize ?? 10
  const flushIntervalMs = options.flushIntervalMs ?? 5000
  const maxBuffer = options.maxBuffer ?? 100
  const maxFailures = options.maxFailures ?? 3
  const transport = options.transport ?? defaultTransport
  const now = options.now ?? (() => new Date())

  let queue: TelemetryEvent[] = []
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | null = null
  let flushing = false

  const schedule = () => {
    if (timer !== null || !enabled) return
    timer = setTimeout(() => {
      timer = null
      void flush()
    }, flushIntervalMs)
  }

  const flush = async (): Promise<void> => {
    if (timer !== null) {
      clearTimeout(timer)
      timer = null
    }
    if (flushing || queue.length === 0) return
    flushing = true
    const batch = queue
    queue = []
    try {
      await transport(endpoint, JSON.stringify({ events: batch }))
      failures = 0
    } catch {
      failures += 1
      // 失败不丢事件：塞回队列头部，超过上限丢最旧的
      if (failures < maxFailures) {
        queue = [...batch, ...queue].slice(-maxBuffer)
      } else {
        queue = []
      }
    } finally {
      flushing = false
    }
  }

  return {
    track(name, props, chapterId) {
      if (!enabled || failures >= maxFailures) return
      if (!NAME_PATTERN.test(name)) return
      const event: TelemetryEvent = { name, ts: now().toISOString() }
      if (chapterId) event.chapterId = chapterId
      if (props && Object.keys(props).length > 0) event.props = props
      queue.push(event)
      if (queue.length > maxBuffer) queue = queue.slice(-maxBuffer)
      if (queue.length >= batchSize) void flush()
      else schedule()
    },
    flush,
    pending: () => [...queue],
    active: () => enabled && failures < maxFailures,
  }
}

/** 全站唯一实例：默认开启，地址可用 VITE_TELEMETRY_ENDPOINT 覆盖 */
export const telemetry: Telemetry = createTelemetry({
  endpoint: import.meta.env.VITE_TELEMETRY_ENDPOINT || '/api/game/telemetry',
  enabled: import.meta.env.VITE_TELEMETRY_ENABLED !== '0',
})
