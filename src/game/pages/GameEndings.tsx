import { useEffect, useState } from 'react'
import { gameApi } from '../api'
import { resolveAssetUrl } from '../assets/registry'
import type { EndingSummary } from '../api/contract'

export default function GameEndings() {
  const [items, setItems] = useState<EndingSummary[]>([])
  const [unlockedIds, setUnlockedIds] = useState<string[]>([])

  useEffect(() => {
    let alive = true
    void Promise.all([gameApi.listEndings(), gameApi.listMyEndings()]).then(([list, mine]) => {
      if (!alive) return
      setItems(list)
      setUnlockedIds(mine)
    })
    return () => {
      alive = false
    }
  }, [])

  // 只展示已解锁的结局：未解锁的保留位置，用问号占位，不剧透标题与插画
  const unlocked = new Set(unlockedIds)

  return (
    <section>
      <h2 className="g-section-title">
        结局收藏（已解锁 {unlockedIds.length} / {items.length}）
      </h2>
      {items.length === 0 ? (
        <div className="g-empty">
          <p>尚无已发布的结局。</p>
          <p className="g-note">结局由剧情分支解锁，随章节发布后进入本列表。</p>
        </div>
      ) : (
        <div className="g-list">
          {items.map((e) => {
            const isUnlocked = unlocked.has(e.id)
            const cover = isUnlocked ? resolveAssetUrl(e.illustrationAssetId) : null
            return (
              <article className="g-item" key={e.id}>
                {cover ? (
                  <img className="g-chapter-cover" src={cover} alt={e.title} width={1920} height={1080} loading="lazy" />
                ) : null}
                <div className="g-item-head">
                  <h3 className="g-item-title">{isUnlocked ? e.title : '？？？'}</h3>
                  <span className="g-badge">{isUnlocked ? e.kind : '未解锁'}</span>
                </div>
                <p className="g-item-text">
                  {isUnlocked ? e.description : '通关对应分支后解锁。'}
                </p>
              </article>
            )
          })}
        </div>
      )}
      <p className="g-note">结局在剧情推进到分支终点时解锁；解锁记录随存档保存。</p>
    </section>
  )
}
