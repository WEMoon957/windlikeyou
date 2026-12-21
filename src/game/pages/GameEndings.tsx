import { useEffect, useState } from 'react'
import { gameApi } from '../api'
import type { EndingSummary } from '../api/contract'

export default function GameEndings() {
  const [items, setItems] = useState<EndingSummary[]>([])

  useEffect(() => {
    let alive = true
    void gameApi.listEndings().then((v) => {
      if (alive) setItems(v)
    })
    return () => {
      alive = false
    }
  }, [])

  return (
    <section>
      <h2 className="g-section-title">结局收藏（{items.length}）</h2>
      {items.length === 0 ? (
        <div className="g-empty">
          <p>尚无已发布的结局。</p>
          <p className="g-note">结局配置待作者确认，不进入发布版本；解锁记录将在剧情引擎上线后写入。</p>
        </div>
      ) : (
        <div className="g-list">
          {items.map((e) => (
            <article className="g-item" key={e.id}>
              <div className="g-item-head">
                <h3 className="g-item-title">{e.title}</h3>
                <span className="g-badge">{e.kind}</span>
              </div>
              <p className="g-item-text">{e.description}</p>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
