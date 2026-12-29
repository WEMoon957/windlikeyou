import { Link } from 'react-router-dom'

export default function NotFound({
  title = '页面未找到',
  note = '你访问的页面不存在，或已经被移走。',
  backTo = '/',
  backLabel = '返回封面',
}: {
  title?: string
  note?: string
  backTo?: string
  backLabel?: string
}) {
  return (
    <div className="page">
      <header className="page-head">
        <p className="page-kicker">迷途</p>
        <h1 className="page-title">{title}</h1>
        <div className="divider" aria-hidden="true">
          <span>◆</span>
        </div>
        <p className="page-desc">{note}</p>
        <p className="not-found-action">
          <Link className="btn btn-primary" to={backTo}>
            {backLabel}
          </Link>
        </p>
      </header>
    </div>
  )
}
