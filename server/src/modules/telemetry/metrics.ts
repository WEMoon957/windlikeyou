import type { Queryable } from '../../database/client'

/** 激活漏斗：来了 → 开始玩 → 玩完一章 */
export const ACTIVATION_FUNNEL = ['page_view', 'chapter_start', 'chapter_complete'] as const
/** 付费漏斗：看到付费墙 → 点了解锁 → 发起支付 → 支付成功 */
export const PAYMENT_FUNNEL = ['paywall_impression', 'paywall_click', 'checkout_start', 'purchase_success'] as const

export interface FunnelStep {
  step: string
  event: string
  count: number
  visitors: number
  /** 相对上一步的访客转化率；第一步为 null */
  conversionFromPrevious: number | null
}

/** 队列留存：同一天首次出现的访客，在第 1/3/7 天回访的比例（0–1） */
export interface CohortRetention {
  date: string
  size: number
  /** 对应日期尚未到来（队列太年轻）时为 null */
  d1: number | null
  d3: number | null
  d7: number | null
}

/** 会员指标：当前有效会员 + 区间内发放/续费/到期/退款作废 */
export interface MembershipMetrics {
  activeMembers: number
  newGrants: number
  renewals: number
  expiringIn7Days: number
  revokedGrants: number
  byProduct: { productCode: string; grants: number; days: number }[]
}

/** 渠道归因行：按 source + medium 聚合 */
export interface AcquisitionRow {
  source: string
  medium: string
  visitors: number
  paywallImpressions: number
  purchases: number
}

export interface MetricsReport {
  range: { days: number; from: string; to: string }
  visitors: { total: number; daily: { date: string; visitors: number }[] }
  events: { name: string; count: number; visitors: number }[]
  funnels: { activation: FunnelStep[]; payment: FunnelStep[] }
  revenue: {
    paidOrders: number
    /** 单一币种时为总额；多币种混用时为 0，请看 byCurrency */
    grossCents: number
    /** 单一币种时为该币种；多币种混用时为 MIXED */
    currency: string
    byCurrency: { currency: string; orders: number; grossCents: number }[]
    byProduct: { productCode: string; title: string; currency: string; orders: number; grossCents: number }[]
  }
  retention: {
    checkins: number
    checkinUsers: number
    avgStreak: number
    cohorts: CohortRetention[]
    /** 区间内按用户取最大连续签到天数后分桶 */
    checkinStreak: { '1': number; '2-3': number; '4-7': number; '8+': number }
  }
  membership: MembershipMetrics
  conversion: {
    paywallToCheckout: number | null
    checkoutToPurchase: number | null
    activationRate: number | null
  }
  acquisition: AcquisitionRow[]
}

const round = (value: number): number => Math.round(value * 1000) / 1000

/** 东八区自然日 YYYY-MM-DD：签到、队列与日访客统一口径 */
const shanghaiDay = (date: Date): string =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)

/** 纯日期加减（按 UTC 计算，避免本地时区导致日期漂移） */
const shiftDay = (day: string, offset: number): string => {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, date + offset)).toISOString().slice(0, 10)
}

function buildFunnel(steps: readonly string[], counts: Map<string, { count: number; visitors: number }>): FunnelStep[] {
  let previous: number | null = null
  return steps.map((event, index) => {
    const hit = counts.get(event) ?? { count: 0, visitors: 0 }
    const conversion = index === 0 || previous === null || previous === 0 ? null : round(hit.visitors / previous)
    previous = hit.visitors
    return { step: `${index + 1}`, event, count: hit.count, visitors: hit.visitors, conversionFromPrevious: conversion }
  })
}

/** 运营指标：漏斗、留存、会员、营收与渠道归因。金额来自已支付订单，不含未支付与退款。 */
export async function buildMetrics(db: Queryable, days: number): Promise<MetricsReport> {
  const safeDays = Math.min(Math.max(Math.trunc(days) || 7, 1), 90)
  const to = new Date()
  const from = new Date(to.getTime() - safeDays * 86_400_000)

  const eventRows = await db.query<{ event_name: string; count: string; visitors: string }>(
    `SELECT event_name, count(*)::text AS count, count(DISTINCT visitor_hash)::text AS visitors
     FROM telemetry_events
     WHERE created_at >= $1
     GROUP BY event_name
     ORDER BY count(*) DESC
     LIMIT 60`,
    [from.toISOString()],
  )
  const counts = new Map<string, { count: number; visitors: number }>()
  for (const row of eventRows.rows) {
    counts.set(row.event_name, { count: Number(row.count), visitors: Number(row.visitors) })
  }

  const dailyRows = await db.query<{ day: string; visitors: string }>(
    `SELECT to_char(created_at AT TIME ZONE 'Asia/Shanghai', 'YYYY-MM-DD') AS day,
            count(DISTINCT visitor_hash)::text AS visitors
     FROM telemetry_events
     WHERE created_at >= $1
     GROUP BY 1
     ORDER BY 1`,
    [from.toISOString()],
  )

  const totalVisitors = await db.query<{ visitors: string }>(
    'SELECT count(DISTINCT visitor_hash)::text AS visitors FROM telemetry_events WHERE created_at >= $1',
    [from.toISOString()],
  )

  // 营收按币种分组：混币种直接相加没有意义，宁可给 MIXED 也不给一个假数字
  const revenueRows = await db.query<{ currency: string; orders: string; gross: string }>(
    `SELECT currency, count(*)::text AS orders, coalesce(sum(amount_cents), 0)::text AS gross
     FROM commerce_orders WHERE status = 'paid' AND paid_at >= $1
     GROUP BY currency ORDER BY currency`,
    [from.toISOString()],
  )
  const byProductRows = await db.query<{
    product_code: string
    title: string
    currency: string
    orders: string
    gross: string
  }>(
    `SELECT o.product_code, p.title, o.currency, count(*)::text AS orders, coalesce(sum(o.amount_cents), 0)::text AS gross
     FROM commerce_orders o
     JOIN commerce_products p ON p.code = o.product_code
     WHERE o.status = 'paid' AND o.paid_at >= $1
     GROUP BY o.product_code, p.title, o.currency
     ORDER BY sum(o.amount_cents) DESC`,
    [from.toISOString()],
  )

  // 签到按东八区自然日写入，比较基准也必须用东八区日期
  const fromDay = shanghaiDay(from)
  const checkinRows = await db.query<{ checkins: string; users: string; avg_streak: string | null }>(
    `SELECT count(*)::text AS checkins, count(DISTINCT user_id)::text AS users, avg(streak)::text AS avg_streak
     FROM player_checkins WHERE checkin_date >= $1::date`,
    [fromDay],
  )

  // 连续签到分布：同一用户只取区间内最大 streak，再分桶
  const streakRows = await db.query<{ bucket: string; users: string }>(
    `WITH max_streak AS (
       SELECT user_id, max(streak) AS streak
       FROM player_checkins
       WHERE checkin_date >= $1::date
       GROUP BY user_id
     )
     SELECT CASE WHEN streak = 1 THEN '1'
                 WHEN streak <= 3 THEN '2-3'
                 WHEN streak <= 7 THEN '4-7'
                 ELSE '8+' END AS bucket,
            count(*)::text AS users
     FROM max_streak
     GROUP BY 1`,
    [fromDay],
  )
  const checkinStreak: MetricsReport['retention']['checkinStreak'] = { '1': 0, '2-3': 0, '4-7': 0, '8+': 0 }
  for (const row of streakRows.rows) {
    if (row.bucket in checkinStreak) checkinStreak[row.bucket as keyof typeof checkinStreak] = Number(row.users)
  }

  // 队列留存：两步聚合，避免对 telemetry_events 写扫全表的子查询。
  // 口径近似：只在「区间起点 - 30 天」内回看首次出现，更早出现过的老访客视为老访客
  // （若老访客在回看窗口内恰好没出现，会被当成窗口内的新访客——这是为了性能接受的取舍）。
  // ① 首次出现：按 visitor_hash 取 min(created_at)，只利用 created_at 索引扫回看窗口；
  // ② 按 (visitor_hash, 日期) 去重：区间内任意事件都算当天出现，再判第 1/3/7 天是否回访。
  const lookback = new Date(from.getTime() - 30 * 86_400_000)
  const cohortRows = await db.query<{ date: string; size: string; d1: string; d3: string; d7: string }>(
    `WITH first_seen AS (
       SELECT visitor_hash, min(created_at) AS first_at
       FROM telemetry_events
       WHERE created_at >= $1
       GROUP BY visitor_hash
       HAVING min(created_at) >= $2
     ),
     cohort AS (
       SELECT visitor_hash, (first_at AT TIME ZONE 'Asia/Shanghai')::date AS cohort_day
       FROM first_seen
     ),
     visits AS (
       SELECT DISTINCT visitor_hash, (created_at AT TIME ZONE 'Asia/Shanghai')::date AS day
       FROM telemetry_events
       WHERE created_at >= $2
     ),
     flags AS (
       SELECT c.cohort_day,
              max(CASE WHEN v.day - c.cohort_day = 1 THEN 1 ELSE 0 END) AS d1,
              max(CASE WHEN v.day - c.cohort_day = 3 THEN 1 ELSE 0 END) AS d3,
              max(CASE WHEN v.day - c.cohort_day = 7 THEN 1 ELSE 0 END) AS d7
       FROM cohort c
       LEFT JOIN visits v ON v.visitor_hash = c.visitor_hash
       GROUP BY c.visitor_hash, c.cohort_day
     )
     SELECT to_char(cohort_day, 'YYYY-MM-DD') AS date,
            count(*)::text AS size,
            coalesce(sum(d1), 0)::text AS d1,
            coalesce(sum(d3), 0)::text AS d3,
            coalesce(sum(d7), 0)::text AS d7
     FROM flags
     GROUP BY cohort_day
     ORDER BY cohort_day`,
    [lookback.toISOString(), from.toISOString()],
  )
  const todayDay = shanghaiDay(to)
  // 回访日期还没到（队列太年轻）时给 null，而不是把 0 当成「没人回来」
  const cohortRate = (hit: number, size: number, date: string, offset: number): number | null => {
    if (shiftDay(date, offset) > todayDay) return null
    return size === 0 ? null : round(hit / size)
  }
  const cohorts: CohortRetention[] = cohortRows.rows.map((r) => {
    const size = Number(r.size)
    return {
      date: r.date,
      size,
      d1: cohortRate(Number(r.d1), size, r.date, 1),
      d3: cohortRate(Number(r.d3), size, r.date, 3),
      d7: cohortRate(Number(r.d7), size, r.date, 7),
    }
  })

  // 会员现状：有效会员 = player_entitlements 中 kind=membership 且未过期
  const membershipState = await db.query<{ active: string; expiring: string }>(
    `SELECT count(DISTINCT user_id) FILTER (WHERE expires_at > now())::text AS active,
            count(DISTINCT user_id) FILTER (WHERE expires_at > now() AND expires_at <= now() + interval '7 days')::text AS expiring
     FROM player_entitlements
     WHERE kind = 'membership'`,
  )
  // 区间内会员发放流水：同一用户按发放时间排序，第 1 条算新开，第 2 条及以后算续费。
  // 流水口径包含后续被退款作废的发放，退款另由 revokedGrants 单独体现。
  const membershipGrantRows = await db.query<{ new_grants: string; renewals: string }>(
    `WITH grants AS (
       SELECT user_id, granted_at, id,
              row_number() OVER (PARTITION BY user_id ORDER BY granted_at, id) AS seq
       FROM player_entitlement_grants
       WHERE kind = 'membership' AND granted_at >= $1
     )
     SELECT count(*) FILTER (WHERE seq = 1)::text AS new_grants,
            count(*) FILTER (WHERE seq > 1)::text AS renewals
     FROM grants`,
    [from.toISOString()],
  )
  // 按商品聚合发放天数：需要订单信息，兑换发放没有订单，归为 (redeem)
  const membershipProductRows = await db.query<{ product_code: string; grants: string; days: string }>(
    `SELECT coalesce(o.product_code, '(redeem)') AS product_code,
            count(*)::text AS grants,
            coalesce(sum(g.days), 0)::text AS days
     FROM player_entitlement_grants g
     LEFT JOIN commerce_orders o ON o.id = g.order_id
     WHERE g.kind = 'membership' AND g.granted_at >= $1
     GROUP BY 1
     ORDER BY count(*) DESC, 1`,
    [from.toISOString()],
  )
  const revokedGrantRows = await db.query<{ revoked: string }>(
    `SELECT count(*)::text AS revoked
     FROM player_entitlement_grants
     WHERE kind = 'membership' AND revoked_at IS NOT NULL AND revoked_at >= $1`,
    [from.toISOString()],
  )

  // 渠道归因：utm_source / utm_medium 缺失或空串归为 (direct)；visitors 去重，曝光与购买按事件计数
  const acquisitionRows = await db.query<{
    source: string
    medium: string
    visitors: string
    paywall_impressions: string
    purchases: string
  }>(
    `SELECT coalesce(nullif(props->>'utm_source', ''), '(direct)') AS source,
            coalesce(nullif(props->>'utm_medium', ''), '(direct)') AS medium,
            count(DISTINCT visitor_hash)::text AS visitors,
            count(*) FILTER (WHERE event_name = 'paywall_impression')::text AS paywall_impressions,
            count(*) FILTER (WHERE event_name = 'purchase_success')::text AS purchases
     FROM telemetry_events
     WHERE created_at >= $1
     GROUP BY 1, 2
     ORDER BY count(DISTINCT visitor_hash) DESC, 1, 2`,
    [from.toISOString()],
  )

  const funnelVisitors = (event: string): number => counts.get(event)?.visitors ?? 0
  const ratio = (numerator: number, denominator: number): number | null =>
    denominator === 0 ? null : round(numerator / denominator)

  const byCurrency = revenueRows.rows.map((r) => ({
    currency: r.currency,
    orders: Number(r.orders),
    grossCents: Number(r.gross),
  }))
  const single = byCurrency.length === 1 ? byCurrency[0] : null

  return {
    range: { days: safeDays, from: from.toISOString(), to: to.toISOString() },
    visitors: {
      total: Number(totalVisitors.rows[0]?.visitors ?? 0),
      daily: dailyRows.rows.map((r) => ({ date: r.day, visitors: Number(r.visitors) })),
    },
    events: eventRows.rows.map((r) => ({
      name: r.event_name,
      count: Number(r.count),
      visitors: Number(r.visitors),
    })),
    funnels: {
      activation: buildFunnel(ACTIVATION_FUNNEL, counts),
      payment: buildFunnel(PAYMENT_FUNNEL, counts),
    },
    revenue: {
      paidOrders: byCurrency.reduce((sum, c) => sum + c.orders, 0),
      grossCents: single ? single.grossCents : 0,
      currency: single ? single.currency : byCurrency.length === 0 ? 'CNY' : 'MIXED',
      byCurrency,
      byProduct: byProductRows.rows.map((r) => ({
        productCode: r.product_code,
        title: r.title,
        currency: r.currency,
        orders: Number(r.orders),
        grossCents: Number(r.gross),
      })),
    },
    retention: {
      checkins: Number(checkinRows.rows[0]?.checkins ?? 0),
      checkinUsers: Number(checkinRows.rows[0]?.users ?? 0),
      avgStreak: round(Number(checkinRows.rows[0]?.avg_streak ?? 0)),
      cohorts,
      checkinStreak,
    },
    membership: {
      activeMembers: Number(membershipState.rows[0]?.active ?? 0),
      newGrants: Number(membershipGrantRows.rows[0]?.new_grants ?? 0),
      renewals: Number(membershipGrantRows.rows[0]?.renewals ?? 0),
      expiringIn7Days: Number(membershipState.rows[0]?.expiring ?? 0),
      revokedGrants: Number(revokedGrantRows.rows[0]?.revoked ?? 0),
      byProduct: membershipProductRows.rows.map((r) => ({
        productCode: r.product_code,
        grants: Number(r.grants),
        days: Number(r.days),
      })),
    },
    conversion: {
      // 看到付费墙 → 发起支付的访客转化
      paywallToCheckout: ratio(funnelVisitors('checkout_start'), funnelVisitors('paywall_impression')),
      // 发起支付 → 支付成功（与付费漏斗最后一步一致）
      checkoutToPurchase: ratio(funnelVisitors('purchase_success'), funnelVisitors('checkout_start')),
      // 激活漏斗整体转化：来了 → 玩完一章
      activationRate: ratio(funnelVisitors('chapter_complete'), funnelVisitors('page_view')),
    },
    acquisition: acquisitionRows.rows.map((r) => ({
      source: r.source,
      medium: r.medium,
      visitors: Number(r.visitors),
      paywallImpressions: Number(r.paywall_impressions),
      purchases: Number(r.purchases),
    })),
  }
}
