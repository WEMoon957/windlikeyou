import { useCallback, useState } from 'react'
import { asset } from '../../lib/asset'
import { gameApi } from '../api'
import { resolveSceneBackground } from '../assets/registry'
import { GameEmpty, GameError, GameLoading } from '../components/AsyncState'
import { useAsyncResource } from '../hooks/useAsyncResource'
import { gameModeCopy } from '../modeCopy'

export default function GameWorld() {
  const copy = gameModeCopy(gameApi.mode)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const {
    data,
    loading,
    error,
    reload,
  } = useAsyncResource(
    useCallback(async () => {
      const [scenes, clues] = await Promise.all([gameApi.listScenes(), gameApi.listClues()])
      return { scenes, clues }
    }, []),
    [],
    { fallbackError: '场景数据载入失败' },
  )

  const scenes = data?.scenes ?? []
  const clues = data?.clues ?? []
  const active = scenes.find((s) => s.id === selectedId) ?? scenes[0] ?? null
  const related = clues.filter((c) => c.sceneId === active?.id)

  return (
    <section>
      <h2 className="g-section-title">场景</h2>
      {loading ? (
        <GameLoading label="正在读取场景…" />
      ) : error ? (
        <GameError title={copy.loadErrorTitle} message={error} onRetry={() => void reload()} />
      ) : scenes.length === 0 ? (
        <GameEmpty title="暂无可探索的场景" note="场景发布后会出现在这里。" />
      ) : (
        <>
          <div className="g-grid">
            {scenes.map((s) => {
              // 场景没有站点配图时回落到剧情矢量背景；两者都没有则不渲染 img（避免破图）
              const image = s.image ? asset(s.image) : resolveSceneBackground(s.id)
              return (
                <button
                  type="button"
                  key={s.id}
                  className={`g-card g-card-btn${s.id === active?.id ? ' open' : ''}`}
                  onClick={() => setSelectedId(s.id)}
                  aria-pressed={s.id === active?.id}
                >
                  <span className="g-card-img">
                    {image ? <img src={image} alt={s.imageAlt} width={1920} height={1080} loading="lazy" /> : null}
                  </span>
                  <span className="g-card-body">
                    <span className="g-card-title">{s.name}</span>
                    <span className="g-card-desc">{s.description}</span>
                  </span>
                </button>
              )
            })}
          </div>

          {active && (
            <div className="g-panel">
              <h2>
                {active.name} · 相关线索（{related.length}）
              </h2>
              <div className="g-item-actions">
                <button className="g-btn" disabled>
                  调查
                </button>
                <span className="g-note">{active.note}</span>
              </div>

              {related.length === 0 ? (
                <p className="g-note">该场景暂无已发布的线索。</p>
              ) : (
                <div className="g-list">
                  {related.map((c) => (
                    <article className="g-item" key={c.id}>
                      <div className="g-item-head">
                        <h3 className="g-item-title">{c.title}</h3>
                        <span className="g-item-meta">{c.source}</span>
                      </div>
                      <p className="g-item-text">{c.summary}</p>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  )
}
