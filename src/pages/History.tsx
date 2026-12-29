import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { asset, assetSrcSet } from '../lib/asset'
import {
  historyCategoryLabel,
  historyImportanceLabel,
  historyPhaseLabel,
} from '../history/catalog'
import { eventYearOf, formatEventDate, formatEventMonthDay } from '../history/date'
import { HistoryCharacterLink } from '../history/HistoryCharacterLink'
import { HistoryEmptyArt, TimelineNode } from '../history/HistoryArt'
import { useHistoricalEvents } from '../history/hooks'
import {
  categoryOptions,
  filterHistoricalEvents,
  joinParagraphs,
  listEventYears,
  pickTodayEvents,
  sortHistoricalEvents,
  splitParagraphs,
} from '../history/selectors'
import type { HistoricalEventSummary } from '../history/types'

/**
 * 历史大事件首页：今日大事件 + 编年时间轴 + 年份/分类筛选。
 * 数据经 HistoryApi 读取（local 读静态数据，http 读服务端公开只读接口），这里只做展示与筛选。
 */
export default function History() {
  // 页面打开时的当前日期：本次访问内保持稳定，「今日」严格按设备本地日历日判定
  const now = useMemo(() => new Date(), [])
  const { events: rawEvents, loading, error, reload } = useHistoricalEvents()
  const events = useMemo(() => sortHistoricalEvents(rawEvents), [rawEvents])

  return (
    <div className="page page-history">
      <header className="history-head">
        <p className="page-kicker">枫国史册 · 编年</p>
        <h1 className="page-title">枫国历史大事件</h1>
        <div className="divider" aria-hidden="true">
          <span>◆</span>
        </div>
        <p className="history-subtitle">岁月留痕，史册长存</p>
        <p className="page-desc">枫国世界已发生并正式入册的重大事件，按日期倒序编年于此。</p>
      </header>

      {loading ? (
        <p className="page-loading">史册启卷中…</p>
      ) : error ? (
        <div className="history-empty" role="alert">
          <p className="history-empty-title">史册暂未展开</p>
          <p className="history-empty-note">{error}</p>
          <button className="btn" type="button" onClick={reload}>
            重新展卷
          </button>
        </div>
      ) : (
        <>
          <TodaySection events={pickTodayEvents(events, now)} />
          <Archive events={events} />
        </>
      )}
    </div>
  )
}

/** 今日大事件：只在系统日历日与事件发生日期完全一致时展示，否则给出空状态而不伪造条目 */
function TodaySection({ events }: { events: HistoricalEventSummary[] }) {
  const primary = events[0] ?? null
  const rest = events.slice(1)

  return (
    <section
      className={`today-event${primary ? '' : ' is-empty'}`}
      aria-labelledby="today-heading"
    >
      <span className="today-corner today-corner-tl" aria-hidden="true" />
      <span className="today-corner today-corner-tr" aria-hidden="true" />
      <span className="today-corner today-corner-bl" aria-hidden="true" />
      <span className="today-corner today-corner-br" aria-hidden="true" />

      {/* 有卷首插画时铺成头图：出血到卡片上沿，底部渐隐进宫廷底色 */}
      {primary?.image && (
        <figure className="today-figure">
          <img
            src={asset(primary.image)}
            srcSet={assetSrcSet(primary.image)}
            sizes="100vw"
            alt={primary.imageAlt ?? primary.title}
            width={1920}
            height={1080}
            decoding="async"
          />
        </figure>
      )}

      <p className="today-kicker">今日大事件</p>
      <span className="today-seal" aria-hidden="true">
        史册
      </span>

      {primary ? (
        <>
          <h2 className="today-title" id="today-heading">
            <Link to={`/history/${primary.id}`}>{primary.title}</Link>
          </h2>
          <p className="today-meta">
            <time dateTime={primary.eventDate}>{formatEventDate(primary.eventDate)}</time>
            {' · '}
            {historyCategoryLabel(primary.category)}
          </p>
          <p className="today-tags">
            <span className="history-tag is-importance">
              {historyImportanceLabel(primary.importance)}
            </span>
            <span className="history-tag">{historyPhaseLabel(primary.eventStatus)}</span>
          </p>
          <div className="today-summary">
            {splitParagraphs(primary.summary).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          <div className="today-actions">
            <Link className="btn btn-primary" to={`/history/${primary.id}`}>
              查看事件详情
            </Link>
          </div>
          {rest.length > 0 && (
            <p className="today-rest">
              今日另有
              {rest.map((e, i) => (
                <span key={e.id}>
                  {i > 0 ? '、' : ''}
                  <Link to={`/history/${e.id}`}>{e.title}</Link>
                </span>
              ))}
              同时入册。
            </p>
          )}
        </>
      ) : (
        <>
          <HistoryEmptyArt />
          <h2 className="today-empty-title" id="today-heading">
            今日无大事记入史册
          </h2>
          <p className="today-empty-note">
            史册不为今日虚设条目。待有大事发生，自会在此留痕；已有记载，请阅下方编年。
          </p>
        </>
      )}
    </section>
  )
}

/** 编年时间轴：年份与分类筛选同步到 URL 查询参数，刷新或分享后筛选状态不丢 */
function Archive({ events }: { events: HistoricalEventSummary[] }) {
  const [params, setParams] = useSearchParams()

  const years = useMemo(() => listEventYears(events), [events])
  const rawYear = params.get('year')
  const parsedYear = rawYear && /^\d{4}$/.test(rawYear) ? Number(rawYear) : null
  const year = parsedYear !== null && years.includes(parsedYear) ? parsedYear : null

  // 分类计数跟随当前纪年：先按年份收窄，再统计各门类条数
  const yearScoped = useMemo(
    () => filterHistoricalEvents(events, { year, category: null }),
    [events, year],
  )
  const categories = useMemo(() => categoryOptions(yearScoped), [yearScoped])
  const rawCategory = params.get('category')
  const category =
    rawCategory && categories.some((c) => c.id === rawCategory) ? rawCategory : null

  const visible = useMemo(
    () => filterHistoricalEvents(events, { year, category }),
    [events, year, category],
  )

  const setFilter = (key: 'year' | 'category', value: string | null) => {
    const next = new URLSearchParams(params)
    if (value === null) next.delete(key)
    else next.set(key, value)
    setParams(next, { replace: true })
  }

  const resetFilters = () => setParams(new URLSearchParams(), { replace: true })

  const filtered = year !== null || category !== null
  const countText =
    events.length === 0
      ? '尚无记载'
      : `共 ${events.length} 条记载${filtered ? ` · 当前 ${visible.length} 条` : ''} · 按发生日期倒序`

  return (
    <section className="history-archive" aria-labelledby="archive-heading">
      <header className="history-archive-head">
        <h2 className="history-archive-title" id="archive-heading">
          历史事件时间轴
        </h2>
        <p className="history-archive-count">{countText}</p>
      </header>

      {events.length === 0 ? (
        <div className="history-empty">
          <p className="history-empty-title">史册尚待书写</p>
          <p className="history-empty-note">
            枫国还没有正式入册的历史大事件。待第一条大事记入史册，便会在此留痕。
          </p>
        </div>
      ) : (
        <>
          <div className="history-filters">
            <div className="filter-row">
              <span className="filter-label" id="filter-year-label">
                纪年
              </span>
              <div className="filter-options" role="group" aria-labelledby="filter-year-label">
                <button
                  type="button"
                  className={`filter-chip${year === null ? ' is-active' : ''}`}
                  aria-pressed={year === null}
                  onClick={() => setFilter('year', null)}
                >
                  全部
                  <em>{events.length}</em>
                </button>
                {years.map((y) => {
                  const count = events.filter((e) => eventYearOf(e.eventDate) === y).length
                  return (
                    <button
                      key={y}
                      type="button"
                      className={`filter-chip${year === y ? ' is-active' : ''}`}
                      aria-pressed={year === y}
                      aria-label={`${y} 年，${count} 条记载`}
                      onClick={() => setFilter('year', String(y))}
                    >
                      {y}
                      <em>{count}</em>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="filter-row">
              <span className="filter-label" id="filter-category-label">
                门类
              </span>
              <div className="filter-options" role="group" aria-labelledby="filter-category-label">
                <button
                  type="button"
                  className={`filter-chip${category === null ? ' is-active' : ''}`}
                  aria-pressed={category === null}
                  onClick={() => setFilter('category', null)}
                >
                  全部
                </button>
                {categories.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`filter-chip${category === c.id ? ' is-active' : ''}${c.count === 0 ? ' is-zero' : ''}`}
                    aria-pressed={category === c.id}
                    aria-label={`${c.label}，${c.count} 条记载`}
                    onClick={() => setFilter('category', c.id)}
                  >
                    {c.label}
                    <em>{c.count}</em>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {visible.length === 0 ? (
            <div className="history-empty">
              <p className="history-empty-title">此筛选下暂无记载</p>
              <p className="history-empty-note">换一个纪年或门类试试，或览全部史册。</p>
              <button className="btn btn-sm" type="button" onClick={resetFilters}>
                览全部史册
              </button>
            </div>
          ) : (
            <ol className="timeline">
              {visible.map((event) => (
                <TimelineItem key={event.id} event={event} />
              ))}
            </ol>
          )}
        </>
      )}
    </section>
  )
}

function TimelineItem({ event }: { event: HistoricalEventSummary }) {
  const year = eventYearOf(event.eventDate)
  return (
    <li className={`timeline-item${event.image ? ' has-image' : ''}`}>
      <TimelineNode />
      <time className="timeline-date" dateTime={event.eventDate}>
        <span className="timeline-year">{year ?? '—'}</span>
        <span className="timeline-md">{formatEventMonthDay(event.eventDate)}</span>
      </time>

      <div className="timeline-body">
        <div className="timeline-main">
          <p className="timeline-meta">
            <span className="timeline-cat">{historyCategoryLabel(event.category)}</span>
            <span className="history-tag is-importance">
              {historyImportanceLabel(event.importance)}
            </span>
            <span className="history-tag">{historyPhaseLabel(event.eventStatus)}</span>
          </p>
          <h3 className="timeline-title">
            <Link to={`/history/${event.id}`}>{event.title}</Link>
          </h3>
          <p className="timeline-summary">{joinParagraphs(event.summary)}</p>
          {event.relatedCharacters.length > 0 && (
            <p className="timeline-chars">
              关联人物：
              {event.relatedCharacters.map((c, i) => (
                <span key={c.id}>
                  {i > 0 ? '、' : ''}
                  <HistoryCharacterLink character={c} />
                </span>
              ))}
            </p>
          )}
          <Link
            className="timeline-more"
            to={`/history/${event.id}`}
            aria-label={`查看详情：${event.title}`}
          >
            查看详情 <span aria-hidden="true">→</span>
          </Link>
        </div>

        {/* 缩略图只是标题链接的视觉补充：不进 Tab 顺序、不读屏，避免重复入口 */}
        {event.image && (
          <Link
            className="timeline-thumb"
            to={`/history/${event.id}`}
            tabIndex={-1}
            aria-hidden="true"
          >
            <img
              src={asset(event.image)}
              srcSet={assetSrcSet(event.image)}
              sizes="(max-width: 760px) 100vw, 30vw"
              alt=""
              width={1920}
              height={1080}
              loading="lazy"
              decoding="async"
            />
          </Link>
        )}
      </div>
    </li>
  )
}
