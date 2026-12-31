import { useEffect, useRef, useState } from 'react'
import { shareContent } from '../../lib/share'
import { telemetry, TELEMETRY_EVENTS } from '../../lib/telemetry'

type Phase = 'idle' | 'busy' | 'done' | 'fail'

interface ShareButtonProps {
  /** 分享标题（同时用于可访问名称与 Web Share） */
  title: string
  /** 分享正文：只放可公开内容（作品名、结局名等），不得携带任何身份字段 */
  text: string
  /** 分享链接；缺省用当前页面地址 */
  url?: string
  /** 分享入口来源（例如 endings），写入 share 埋点的 surface 属性 */
  surface: string
  /** 默认按钮文案 */
  label?: string
  /** 可访问名称；不传时直接用 label */
  ariaLabel?: string
  className?: string
}

const BUTTON_TEXT: Record<Exclude<Phase, 'idle'>, string> = {
  busy: '分享中…',
  done: '已分享',
  fail: '请手动复制',
}

export default function ShareButton({
  title,
  text,
  url,
  surface,
  label = '分享',
  ariaLabel,
  className = 'g-btn',
}: ShareButtonProps) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [status, setStatus] = useState('')
  const timer = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (timer.current !== null) window.clearTimeout(timer.current)
    }
  }, [])

  const handleClick = async () => {
    if (phase === 'busy') return
    setPhase('busy')
    setStatus('正在准备分享…')
    const result = await shareContent({ title, text, url })
    // 分享埋点只记录来源、方式与结果，不带任何身份字段
    telemetry.track(TELEMETRY_EVENTS.share, { surface, method: result.method, ok: result.ok })
    if (result.ok) {
      setPhase('done')
      setStatus(result.method === 'clipboard' ? '已复制分享内容' : '已发起分享')
    } else {
      setPhase('fail')
      setStatus('分享失败，请手动复制页面地址')
    }
    if (timer.current !== null) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => {
      setPhase('idle')
      setStatus('')
    }, 2600)
  }

  return (
    <span className="g-share">
      <button
        type="button"
        className={className}
        onClick={() => void handleClick()}
        disabled={phase === 'busy'}
        aria-label={ariaLabel ?? label}
      >
        {phase === 'idle' ? label : BUTTON_TEXT[phase]}
      </button>
      <span className="g-share-status" role="status" aria-live="polite">
        {status}
      </span>
    </span>
  )
}
