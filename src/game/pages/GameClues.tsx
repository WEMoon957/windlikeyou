import { useCallback, useMemo, useState } from 'react'
import { gameApi } from '../api'
import type { CharacterEntry, ClueSummary, SceneSummary } from '../api/contract'
import { getPlayableAsset, listAssets, resolveAssetUrl } from '../assets/registry'
import { GameEmpty, GameError, GameLoading } from '../components/AsyncState'
import { useGame } from '../GameContext'
import { useAsyncResource } from '../hooks/useAsyncResource'
import { gameModeCopy } from '../modeCopy'

type Filter = 'all' | 'collected' | 'uncollected'

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'collected', label: '已收录' },
  { key: 'uncollected', label: '未收录' },
]

interface CluePageData {
  clues: ClueSummary[]
  characters: CharacterEntry[]
  scenes: SceneSummary[]
}

export default function GameClues() {
  const { profile, refresh, mode, ready, error: contextError } = useGame()
  const copy = gameModeCopy(mode)
  const [filter, setFilter] = useState<Filter>('all')

  const {
    data,
    loading: resourceLoading,
    error: resourceError,
    reload,
  } = useAsyncResource<CluePageData>(
    useCallback(async () => {
      const [clues, characters, scenes] = await Promise.all([
        gameApi.listClues(),
        gameApi.listCharacters(),
        gameApi.listScenes(),
      ])
      return { clues, characters, scenes }
    }, []),
    [],
    { fallbackError: '线索档案载入失败' },
  )

  const clues = data?.clues ?? []
  const characters = data?.characters ?? []
  const scenes = data?.scenes ?? []

  const collectedIds = useMemo(() => profile?.collectedClueIds ?? [], [profile])
  const characterName = (id: string) => characters.find((c) => c.id === id)?.name ?? id
  const sceneName = (id: string | null) => (id ? (scenes.find((s) => s.id === id)?.name ?? id) : null)

  const visible = clues.filter((c) =>
    filter === 'all' ? true : filter === 'collected' ? collectedIds.includes(c.id) : !collectedIds.includes(c.id),
  )

  /** 道具与线索图鉴：只展示已审核通过的资产（资产清单可能在运行时被服务端覆盖，需重新求值） */
  const gallery = [...listAssets('item'), ...listAssets('clue')].filter((a) => !!getPlayableAsset(a.assetId))

  const anyError = contextError ?? resourceError
  const loading = resourceLoading || (!ready && !contextError)
  const retry = useCallback(() => {
    void Promise.all([reload(), refresh()])
  }, [reload, refresh])

  return (
    <section>
      <h2 className="g-section-title">
        线索档案{loading || anyError ? '' : `（已收录 ${collectedIds.length} / ${clues.length}）`}
      </h2>
      <p className="g-note">
        {mode === 'http'
          ? '全部线索改写自已发布正文。线索只能由剧情事件发放，是否收录由服务端判定。'
          : '全部线索改写自已发布正文，由剧情事件发放；本地模式下收录记录保存在本机。'}
      </p>

      {anyError ? (
        <GameError title={copy.loadErrorTitle} message={anyError} onRetry={retry} />
      ) : loading ? (
        <GameLoading label="正在读取线索档案…" />
      ) : (
        <>
          <div className="g-filter" role="group" aria-label="筛选">
            {FILTERS.map((f) => (
              <button
                type="button"
                key={f.key}
                className={filter === f.key ? 'active' : undefined}
                onClick={() => setFilter(f.key)}
                aria-pressed={filter === f.key}
              >
                {f.label}
              </button>
            ))}
          </div>

          {visible.length === 0 ? (
            <GameEmpty
              title={clues.length === 0 ? '暂无线索档案' : '没有符合条件的线索。'}
              note={clues.length === 0 ? '线索发布后会出现在这里。' : undefined}
            />
          ) : (
            <div className="g-list">
              {visible.map((c) => {
                const collected = collectedIds.includes(c.id)
                if (!collected) {
                  return (
                    <article className="g-item g-clue-locked" key={c.id}>
                      <div className="g-item-head">
                        <h3 className="g-item-title">未解锁线索</h3>
                        <span className="g-badge">未收录</span>
                      </div>
                      <p className="g-item-text">继续推进剧情，由剧情事件解锁这条线索。</p>
                    </article>
                  )
                }

                const scene = sceneName(c.sceneId)
                const image = resolveAssetUrl(c.imageAssetId)
                return (
                  <article className="g-item" key={c.id}>
                    <div className="g-item-head">
                      <h3 className="g-item-title">{c.title}</h3>
                      <span className="g-badge">已收录</span>
                      <span className="g-item-meta">{c.source}</span>
                    </div>
                    {image ? (
                      <img className="g-clue-img" src={image} alt={c.title} width={1024} height={1024} loading="lazy" />
                    ) : null}
                    <p className="g-item-text">{c.summary}</p>
                    <div className="g-tags">
                      {scene && <span className="g-tag">场景 · {scene}</span>}
                      {c.relatedCharacterIds.map((id) => (
                        <span className="g-tag" key={id}>
                          人物 · {characterName(id)}
                        </span>
                      ))}
                    </div>
                  </article>
                )
              })}
            </div>
          )}

          <div className="g-panel">
            <h2>道具与线索图鉴</h2>
            <p className="g-note">图片由统一资产系统提供（assetId 关联），古琴与箜篌为两种不同乐器。</p>
            <div className="g-gallery">
              {gallery.map((a) => (
                <figure className="g-gallery-item" key={a.assetId}>
                  <img src={resolveAssetUrl(a.assetId) ?? ''} alt={a.name} width={1024} height={1024} loading="lazy" />
                  <figcaption>
                    <strong>{a.name}</strong>
                    <span>{a.description}</span>
                  </figcaption>
                </figure>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  )
}
