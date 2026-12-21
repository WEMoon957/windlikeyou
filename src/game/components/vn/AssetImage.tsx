import { useEffect, useState } from 'react'
import { resolveAssetAlt, resolveAssetUrl } from '../../assets/registry'

interface AssetImageProps {
  assetId: string | undefined | null
  className?: string
  /** 图片缺失时的降级文案；默认用资产名 */
  fallbackText?: string
  /** 装饰性图片可传 true，alt 置空 */
  decorative?: boolean
  onReady?: () => void
}

/**
 * 资产图片：只接受 assetId。
 * - 未登记 / 未审核 / 加载失败时降级为带文案的占位层，不出现破图；
 * - 加载完成前保持透明，避免闪烁。
 */
export function AssetImage({ assetId, className = '', fallbackText, decorative = false, onReady }: AssetImageProps) {
  const url = resolveAssetUrl(assetId)
  const [failed, setFailed] = useState(false)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    setFailed(false)
    setReady(false)
  }, [url])

  if (!url || failed) {
    const label = fallbackText ?? resolveAssetAlt(assetId, '图片缺失')
    return (
      <div className={`vn-asset-fallback ${className}`} role="img" aria-label={label}>
        <span className="vn-asset-fallback-mark" aria-hidden="true" />
        <span className="vn-asset-fallback-text">{label}</span>
      </div>
    )
  }

  return (
    <img
      className={`${className} ${ready ? 'is-ready' : 'is-loading'}`}
      src={url}
      alt={decorative ? '' : resolveAssetAlt(assetId, '')}
      draggable={false}
      decoding="async"
      onLoad={() => {
        setReady(true)
        onReady?.()
      }}
      onError={() => setFailed(true)}
    />
  )
}
