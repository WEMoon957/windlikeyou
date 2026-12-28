import type { ReactNode } from 'react'

export function GameLoading({ label = '数据载入中…', hint }: { label?: string; hint?: string }) {
  return (
    <div className="g-empty g-state is-loading" role="status" aria-live="polite">
      <p className="g-state-title">{label}</p>
      {hint ? <p className="g-note">{hint}</p> : null}
    </div>
  )
}

export function GameError({
  title,
  message,
  onRetry,
  retryLabel = '重试',
}: {
  title: string
  message?: string | null
  onRetry?: () => void
  retryLabel?: string
}) {
  return (
    <div className="g-empty g-state is-error" role="alert">
      <p className="g-state-title">{title}</p>
      {message ? <p className="g-state-message">{message}</p> : null}
      {onRetry ? (
        <div className="g-state-actions">
          <button type="button" className="g-btn" onClick={onRetry}>
            {retryLabel}
          </button>
        </div>
      ) : null}
    </div>
  )
}

export function GameEmpty({ title, note, children }: { title: string; note?: string; children?: ReactNode }) {
  return (
    <div className="g-empty g-state is-empty">
      <p className="g-state-title">{title}</p>
      {note ? <p className="g-note">{note}</p> : null}
      {children ? <div className="g-state-actions">{children}</div> : null}
    </div>
  )
}
