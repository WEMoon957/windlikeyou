import { useEffect, useState } from 'react'
import { gameApi } from '../api'
import { resolveAssetUrl } from '../assets/registry'
import type { EndingSummary, PlayerProfile } from '../api/contract'

export default function GameEndings() {
  const [items, setItems] = useState<EndingSummary[]>([])
  const [profile, setProfile] = useState<PlayerProfile | null>(null)

  useEffect(() => {
    let alive = true
    void Promise.all([gameApi.listEndings(), gameApi.getProfile()]).then(([list, p]) => {
      if (!alive) return
      setItems(list)
      setProfile(p)
    })
    return () => {
      alive = false
    }
  }, [])

  const unlocked = profile?.stats.endingsUnlocked ?? 0

  return (
    <section>
      <h2 className="g-section-title">
        结局收藏（已解锁 {unlocked} / {items.length}）
      </h2>
      {items.length === 0 ? (
        <div className="g-empty">
          <p>尚无已发布的结局。</p>
          <p className="g-note">结局由剧情分支解锁，随章节发布后进入本列表。</p>
        </div>
      ) : (
        <div className="g-list">
          {items.map((e) => {
            const cover = resolveAssetUrl(e.illustrationAssetId)
            return (
              <article className="g-item" key={e.id}>
                {cover ? (
                  <img className="g-chapter-cover" src={cover} alt={e.title} width={1920} height={1080} loading="lazy" />
                ) : null}
                <div className="g-item-head">
                  <h3 className="g-item-title">{e.title}</h3>
                  <span className="g-badge">{e.kind}</span>
                </div>
                <p className="g-item-text">{e.description}</p>
              </article>
            )
          })}
        </div>
      )}
      <p className="g-note">结局在剧情推进到分支终点时解锁；解锁记录随存档保存。</p>
    </section>
  )
}
