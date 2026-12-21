import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { asset } from '../../lib/asset'
import { gameApi } from '../api'
import type { ChapterSummary } from '../api/contract'

export default function GameStory() {
  const [items, setItems] = useState<ChapterSummary[]>([])

  useEffect(() => {
    let alive = true
    void gameApi.listChapters().then((v) => {
      if (alive) setItems(v)
    })
    return () => {
      alive = false
    }
  }, [])

  return (
    <section>
      <h2 className="g-section-title">章节列表</h2>
      <p className="g-note">可玩章节将在作者确认改编内容后上线（Phase 3）。当前可先阅读小说原文。</p>

      <div className="g-list">
        {items.map((c) => (
          <article className="g-item" key={c.id}>
            <div className="g-chapter">
              <img className="g-chapter-cover" src={asset(c.cover)} alt={c.coverAlt} width={1920} height={1080} loading="lazy" />
              <div>
                <div className="g-item-head">
                  <h3 className="g-item-title">
                    {c.number}　{c.title}
                  </h3>
                  <span className="g-badge warn">{c.playable ? '可玩' : '待改编'}</span>
                  <span className="g-item-meta">版本 v{c.version}</span>
                </div>
                <p className="g-item-text">{c.summary}</p>
                <p className="g-note">{c.note}</p>
                <div className="g-item-actions">
                  <button className="g-btn" disabled>
                    {c.playable ? '开始' : '暂未开放'}
                  </button>
                  <Link className="g-btn" to={`/story/${c.sourceChapterId}`}>
                    阅读原文
                  </Link>
                </div>
              </div>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
