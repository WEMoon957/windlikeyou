import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { formatPrice } from '../content/products'
import { telemetry, TELEMETRY_EVENTS } from '../../lib/telemetry'
import type { ProductSummary } from '../api/contract'

/**
 * 付费墙：章节被门禁拦下时展示。
 * 只做三件事：说明为什么进不去、给出价格、把玩家带到「会员与解锁」页。
 */
export default function PaywallDialog({
  chapterId,
  product,
  onClose,
}: {
  chapterId: string
  product: ProductSummary | null
  onClose: () => void
}) {
  const navigate = useNavigate()

  useEffect(() => {
    telemetry.track(
      TELEMETRY_EVENTS.paywallImpression,
      { productCode: product?.code ?? 'unknown' },
      chapterId,
    )
  }, [chapterId, product?.code])

  const go = () => {
    telemetry.track(TELEMETRY_EVENTS.paywallClick, { productCode: product?.code ?? 'unknown' }, chapterId)
    navigate(product ? `/game/membership?product=${encodeURIComponent(product.code)}` : '/game/membership')
  }

  return (
    <div className="g-paywall-overlay" role="dialog" aria-modal="true" aria-labelledby="paywall-title">
      <div className="g-paywall">
        <p className="g-kicker">章节尚未解锁</p>
        <h2 id="paywall-title" className="g-paywall-title">
          {product ? product.title : '该章节需要解锁'}
        </h2>
        <p className="g-note">
          {product?.description ?? '这一章属于付费内容。解锁单章，或开通会员畅玩全部付费章节。'}
        </p>
        {product ? <p className="g-price">{formatPrice(product.priceCents, product.currency)}</p> : null}
        <div className="g-paywall-actions">
          <button type="button" className="g-btn primary" onClick={go}>
            前往解锁
          </button>
          <button type="button" className="g-btn" onClick={onClose}>
            稍后再说
          </button>
        </div>
      </div>
    </div>
  )
}
