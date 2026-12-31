import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ensureSession, gameApi } from '../api'
import type {
  CatalogResult,
  CheckinStatus,
  Entitlements,
  OrderSummary,
  ProductKind,
  ProductSummary,
} from '../api/contract'
import { GameError, GameLoading } from '../components/AsyncState'
import { formatPrice } from '../content/products'
import { findSkillResource } from '../content/skills'
import { useAsyncResource } from '../hooks/useAsyncResource'
import { telemetry, TELEMETRY_EVENTS } from '../../lib/telemetry'
import { attributionProps } from '../../lib/attribution'

const KIND_LABEL: Record<ProductKind, string> = {
  support: '支持创作',
  chapter: '章节解锁',
  membership: '会员',
}

const KIND_ORDER: ProductKind[] = ['support', 'chapter', 'membership']

const STATUS_LABEL: Record<OrderSummary['status'], string> = {
  created: '待支付',
  paid: '已支付',
  expired: '已过期',
  cancelled: '已关闭',
}

const formatTime = (iso: string | null) => {
  if (!iso) return '—'
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString('zh-CN', { hour12: false })
}

const errorText = (e: unknown, fallback: string): string => {
  if (e instanceof Error && e.message.trim()) return e.message
  return fallback
}

/** 是否是「支付渠道未接入」类错误：本地模式与未配置支付的服务端都会走到这里 */
const isPaymentUnavailable = (e: unknown): boolean => {
  const code = (e as { code?: string } | null)?.code
  if (code === 'PAYMENT_UNAVAILABLE') return true
  return e instanceof Error && /支付/.test(e.message)
}

interface MembershipData {
  catalog: CatalogResult
  entitlements: Entitlements
  orders: OrderSummary[]
  checkin: CheckinStatus
}

export default function GameMembership() {
  const [params] = useSearchParams()
  const focusProduct = params.get('product')

  const [toast, setToast] = useState('')
  const [toastKind, setToastKind] = useState<'ok' | 'warn'>('ok')
  const [busy, setBusy] = useState(false)
  const [redeemCode, setRedeemCode] = useState('')

  const { data, loading, error, reload } = useAsyncResource<MembershipData>(
    useCallback(async () => {
      await ensureSession()
      const [catalog, entitlements, orders, checkin] = await Promise.all([
        gameApi.listProducts(),
        gameApi.getEntitlements(),
        gameApi.listOrders(10),
        gameApi.getCheckin(),
      ])
      return { catalog, entitlements, orders, checkin }
    }, []),
    [],
    { fallbackError: '会员与解锁信息载入失败' },
  )

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(''), 4000)
    return () => window.clearTimeout(id)
  }, [toast])

  const grouped = useMemo(() => {
    const products = data?.catalog.products ?? []
    return KIND_ORDER.map((kind) => ({ kind, items: products.filter((p) => p.kind === kind) })).filter(
      (g) => g.items.length > 0,
    )
  }, [data?.catalog.products])

  const say = (text: string, kind: 'ok' | 'warn' = 'ok') => {
    setToast(text)
    setToastKind(kind)
  }

  const run = async (task: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    try {
      await task()
    } catch (e) {
      say(errorText(e, '操作失败，请稍后重试'), 'warn')
    } finally {
      setBusy(false)
    }
  }

  const buy = (product: ProductSummary) =>
    run(async () => {
      // 即使支付渠道尚未接入也记录意图：用于在采购支付渠道之前先测出真实需求
      telemetry.track(TELEMETRY_EVENTS.checkoutStart, {
        productCode: product.code,
        kind: product.kind,
        ...attributionProps(),
      })

      let created: Awaited<ReturnType<typeof gameApi.createOrder>>
      try {
        created = await gameApi.createOrder(product.code)
      } catch (e) {
        if (isPaymentUnavailable(e)) {
          // 支付渠道未接入：明确告知，同时保留刚才记录的购买意向
          say(`${errorText(e, '支付渠道尚未接入')}（已记录你的购买意向）`, 'warn')
          return
        }
        throw e
      }
      const { order, checkout } = created

      if (checkout.mode === 'sandbox') {
        const result = await gameApi.mockPayOrder(order.id)
        telemetry.track(TELEMETRY_EVENTS.purchaseSuccess, {
          productCode: product.code,
          kind: product.kind,
          sandbox: true,
          ...attributionProps(),
        })
        await reload()
        say(
          result.alreadyPaid
            ? '该订单此前已完成支付'
            : `支付成功（演示）：已获得「${product.title}」对应权益`,
        )
        return
      }

      if (checkout.mode === 'redirect' && checkout.payUrl) {
        window.location.href = checkout.payUrl
        return
      }

      await reload()
      say('订单已创建：完成付款后权益会自动到账', 'ok')
    })

  const redeem = () =>
    run(async () => {
      const code = redeemCode.trim()
      if (!code) {
        say('请输入兑换码', 'warn')
        return
      }
      const result = await gameApi.redeem(code)
      telemetry.track(TELEMETRY_EVENTS.redeemSuccess, { productCode: result.productCode })
      setRedeemCode('')
      await reload()
      say('兑换成功，权益已到账')
    })

  const doCheckin = () =>
    run(async () => {
      const result = await gameApi.checkin()
      if (result.granted) {
        telemetry.track(TELEMETRY_EVENTS.checkin, { streak: result.streak, amount: result.nextReward.amount })
        const name = findSkillResource(result.nextReward.code)?.name ?? result.nextReward.code
        say(`签到成功：连续 ${result.streak} 天，获得${name} ×${result.nextReward.amount}`)
      } else {
        say('今天已经签过到了，明天再来')
      }
      await reload()
    })

  if (loading && !data) return <GameLoading label="正在读取会员与解锁信息…" />
  if (error && !data) return <GameError title="读取失败" message={error} onRetry={() => void reload()} />
  if (!data) return null

  const { catalog, entitlements, orders, checkin } = data
  const rewardName = findSkillResource(checkin.nextReward.code)?.name ?? checkin.nextReward.code
  /** 本地模式没有后端：既不能真实支付，也用不了服务端签发的兑换码 */
  const isLocal = gameApi.mode === 'local'
  const commerceDisabled = isLocal && !catalog.sandbox

  const checkinCard = (
    <div className="g-checkin">
      <div>
        <h3 className="g-item-title">每日签到</h3>
        <p className="g-note">
          连续签到越久奖励越高（封顶 5），会员期间翻倍。今天可获得{rewardName} ×{checkin.nextReward.amount}。
        </p>
        <p className="g-note">
          当前连续 <b>{checkin.streak}</b> 天
          {checkin.lastCheckinDate ? `　最近签到：${checkin.lastCheckinDate}` : ''}
        </p>
      </div>
      <button type="button" className="g-btn primary" onClick={doCheckin} disabled={busy || checkin.checkedToday}>
        {checkin.checkedToday ? '今日已签到' : '签到'}
      </button>
    </div>
  )

  // 单机版本：没有商店、账号与兑换码，页面只保留签到与说明，避免满屏不可用的购买入口。
  // 云端模式与演示模式（VITE_COMMERCE_DEMO=1）仍显示完整商品与订单。
  if (isLocal && !catalog.sandbox) {
    return (
      <section>
        <h2 className="g-section-title">单机模式</h2>
        <p className="g-banner is-warn">当前是单机版本：进度与存档只保存在本机，没有商店、购买与账号功能。</p>
        {toast ? (
          <p className={toastKind === 'warn' ? 'g-toast is-error' : 'g-toast'} role="status">
            {toast}
          </p>
        ) : null}
        {checkinCard}
        <p className="g-note">换设备或清理浏览器数据前，请在「我的进度 → 数据管理」里导出存档备份文件。</p>
      </section>
    )
  }

  return (
    <section>
      <h2 className="g-section-title">会员与解锁</h2>

      {catalog.sandbox ? (
        <p className="g-banner is-sandbox">
          演示模式：以下购买均为<strong>模拟支付</strong>，不会产生任何真实扣费；未上架的商品也会出现在这里，仅用于验证付费链路。
        </p>
      ) : null}
      {!catalog.sandbox && isLocal ? (
        <p className="g-banner is-warn">
          本地模式：不提供真实支付，兑换码也由服务端签发。购买与兑换需要在云端模式下进行；权益与订单体系已经就绪。
        </p>
      ) : null}
      {!catalog.sandbox && !isLocal && catalog.payment === 'none' ? (
        <p className="g-banner is-warn">
          支付渠道尚未接入：现在无法完成购买，但可以先点「购买」登记意向，或使用兑换码。权益与订单体系已经就绪，接入渠道后即可开卖。
        </p>
      ) : null}

      {toast ? (
        <p className={toastKind === 'warn' ? 'g-toast is-error' : 'g-toast'} role="status">
          {toast}
        </p>
      ) : null}

      <div className="g-status">
        <span>
          会员：<b>{entitlements.membership?.active ? `有效至 ${formatTime(entitlements.membership.expiresAt)}` : '未开通'}</b>
        </span>
        <span>
          已解锁章节：<b>{entitlements.chapters.length}</b>
        </span>
        <span>
          支持者徽章：<b>{entitlements.supporter ? '已获得' : '未获得'}</b>
        </span>
      </div>

      {checkinCard}

      {grouped.length === 0 ? (
        <p className="g-note">暂时没有上架的商品。</p>
      ) : (
        grouped.map((group) => (
          <div key={group.kind}>
            <h3 className="g-shop-group">{KIND_LABEL[group.kind]}</h3>
            <div className="g-shop">
              {group.items.map((product) => (
                <article
                  key={product.code}
                  className={`g-shop-item${product.sandboxOnly ? ' is-draft' : ''}`}
                  data-focused={product.code === focusProduct ? 'true' : undefined}
                >
                  <div className="g-shop-main">
                    <h4 className="g-shop-title">
                      {product.title}
                      {product.sandboxOnly ? <span className="g-badge warn">未上架</span> : null}
                    </h4>
                    <p className="g-shop-desc">{product.description}</p>
                  </div>
                  <div className="g-shop-side">
                    <span className="g-price">{formatPrice(product.priceCents, product.currency)}</span>
                    <button
                      type="button"
                      className="g-btn"
                      onClick={() => void buy(product)}
                      disabled={busy || commerceDisabled}
                      title={commerceDisabled ? '本地模式不提供真实支付' : undefined}
                    >
                      {product.kind === 'support' ? '支持' : '购买'}
                    </button>
                  </div>
                </article>
              ))}
            </div>
          </div>
        ))
      )}

      <h3 className="g-shop-group">兑换码</h3>
      <div className="g-redeem">
        <label className="g-note" htmlFor="redeem-code">
          有兑换码？输入后权益立即到账（每个码每人限用一次）。
        </label>
        <div className="g-redeem-row">
          <input
            id="redeem-code"
            className="g-input"
            value={redeemCode}
            onChange={(e) => setRedeemCode(e.target.value)}
            placeholder="XXXX-XXXX-XXXX"
            autoComplete="off"
            maxLength={32}
          />
          <button type="button" className="g-btn" onClick={() => void redeem()} disabled={busy || commerceDisabled}>
            兑换
          </button>
        </div>
      </div>

      <h3 className="g-shop-group">最近订单</h3>
      {orders.length === 0 ? (
        <p className="g-note">还没有订单。</p>
      ) : (
        <ul className="g-orders">
          {orders.map((order) => (
            <li key={order.id} className="g-order">
              <span>
                {order.productTitle}
                <span className="g-item-meta">　{formatTime(order.createdAt)}</span>
              </span>
              <span>
                <b>{formatPrice(order.amountCents, order.currency)}</b>
                <span className={`g-badge${order.status === 'paid' ? '' : ' warn'}`}>{STATUS_LABEL[order.status]}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
