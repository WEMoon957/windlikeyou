import { useMemo } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  historyCategoryLabel,
  historyImportanceLabel,
  historyPhaseLabel,
} from '../history/catalog'
import { formatEventDate } from '../history/date'
import { HistoryCharacterLink } from '../history/HistoryCharacterLink'
import { HistoryFigure } from '../history/HistoryArt'
import { useHistoricalEvent, useHistoricalEvents } from '../history/hooks'
import { sortHistoricalEvents, splitParagraphs } from '../history/selectors'

/**
 * 历史事件详情：独立的档案阅读页。
 * 页面结构分三层——宫廷底色的卷首与档案提要、宣纸长文的「史册正文」、卷末的相关事件与相邻条目，
 * 所有字段来自 HistoryApi.getEvent（http 模式下由服务端解析相关事件并隔离草稿）。
 */
export default function HistoryDetail() {
  const { id } = useParams()
  const { event, loading, error, reload } = useHistoricalEvent(id)
  const { events } = useHistoricalEvents()
  const ordered = useMemo(() => sortHistoricalEvents(events), [events])

  const index = event ? ordered.findIndex((e) => e.id === event.id) : -1
  const prev = index > 0 ? ordered[index - 1] : null
  const next = index >= 0 && index < ordered.length - 1 ? ordered[index + 1] : null

  if (loading) {
    return (
      <div className="page page-history-detail">
        <Link to="/history" className="back-link">
          ← 返回历史大事件
        </Link>
        <p className="page-loading">史册启卷中…</p>
      </div>
    )
  }

  if (error) {
    return (
      <div className="page page-history-detail">
        <Link to="/history" className="back-link">
          ← 返回历史大事件
        </Link>
        <div className="history-empty" role="alert">
          <p className="history-empty-title">史册暂未展开</p>
          <p className="history-empty-note">{error}</p>
          <button className="btn" type="button" onClick={reload}>
            重新展卷
          </button>
        </div>
      </div>
    )
  }

  if (!event) {
    return (
      <div className="page page-history-detail">
        <Link to="/history" className="back-link">
          ← 返回历史大事件
        </Link>
        <div className="history-empty">
          <p className="history-empty-title">此条目未载于史册</p>
          <p className="history-empty-note">该条目不存在，或尚未载入公开史册。</p>
          <Link className="btn" to="/history">
            返回历史大事件
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="page page-history-detail">
      <Link to="/history" className="back-link">
        ← 返回历史大事件
      </Link>

      <header className="dossier-head">
        <p className="dossier-kicker">枫国史册 · {historyCategoryLabel(event.category)}</p>
        <h1 className="dossier-title">{event.title}</h1>
        <div className="divider" aria-hidden="true">
          <span>◆</span>
        </div>
        <p className="dossier-sub">
          <time dateTime={event.eventDate}>{formatEventDate(event.eventDate)}</time>
          <span aria-hidden="true"> · </span>
          {historyCategoryLabel(event.category)}
        </p>
      </header>

      {event.image && (
        <HistoryFigure
          image={event.image}
          alt={event.imageAlt ?? event.title}
          caption={event.imageCaption}
        />
      )}

      <dl className="dossier-facts">
        <div className="dossier-fact">
          <dt>发生日期</dt>
          <dd>
            <time dateTime={event.eventDate}>{formatEventDate(event.eventDate)}</time>
          </dd>
        </div>
        <div className="dossier-fact">
          <dt>事件分类</dt>
          <dd>{historyCategoryLabel(event.category)}</dd>
        </div>
        <div className="dossier-fact">
          <dt>事件级别</dt>
          <dd>{historyImportanceLabel(event.importance)}</dd>
        </div>
        <div className="dossier-fact">
          <dt>事件状态</dt>
          <dd>{historyPhaseLabel(event.eventStatus)}</dd>
        </div>
        <div className="dossier-fact">
          <dt>关联人物</dt>
          <dd>
            {event.relatedCharacters.length > 0 ? (
              event.relatedCharacters.map((c, i) => (
                <span key={c.id}>
                  {i > 0 ? '、' : ''}
                  <HistoryCharacterLink character={c} showPortrait />
                </span>
              ))
            ) : (
              <span className="dossier-none">暂无记载</span>
            )}
          </dd>
        </div>
      </dl>

      <article className="dossier-scroll">
        <span className="dossier-seal" aria-hidden="true">
          史册
        </span>

        <section className="dossier-section" aria-labelledby="dossier-summary">
          <h2 id="dossier-summary">事件摘要</h2>
          <div className="dossier-lead">
            {splitParagraphs(event.summary).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </section>

        <section className="dossier-section" aria-labelledby="dossier-content">
          <h2 id="dossier-content">事件描述</h2>
          <div className="dossier-text">
            {splitParagraphs(event.content).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </section>

        <section
          className="dossier-section dossier-significance"
          aria-labelledby="dossier-significance"
        >
          <h2 id="dossier-significance">历史意义</h2>
          <div className="dossier-text">
            {splitParagraphs(event.historicalSignificance).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
        </section>

        <p className="dossier-colophon">枫国史册 · 编年条目「{event.id}」</p>
      </article>

      {event.relatedEvents.length > 0 && (
        <section className="related-events" aria-labelledby="related-heading">
          <h2 className="related-title" id="related-heading">
            相关事件
          </h2>
          <ul className="related-list">
            {event.relatedEvents.map((item) => (
              <li key={item.id}>
                <Link className="related-item" to={`/history/${item.id}`}>
                  <time className="related-date" dateTime={item.eventDate}>
                    {formatEventDate(item.eventDate)}
                  </time>
                  <span className="related-name">{item.title}</span>
                  <span className="related-cat">
                    {historyCategoryLabel(item.category)} · {historyImportanceLabel(item.importance)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(prev || next) && (
        <nav className="detail-nav dossier-nav" aria-label="编年相邻条目">
          {prev ? <Link to={`/history/${prev.id}`}>← {prev.title}</Link> : <span />}
          {next ? <Link to={`/history/${next.id}`}>{next.title} →</Link> : <span />}
        </nav>
      )}
    </div>
  )
}
