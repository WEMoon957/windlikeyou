import { useEffect, useMemo, useState } from 'react'
import { gameApi } from '../api'
import type { CharacterEntry, ClueSummary, PendingPlaceholder, SceneSummary } from '../api/contract'
import { useGame } from '../GameContext'

type Filter = 'all' | 'collected' | 'uncollected'

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: '全部' },
  { key: 'collected', label: '已收录' },
  { key: 'uncollected', label: '未收录' },
]

export default function GameClues() {
  const { profile, refresh, mode } = useGame()
  const [clues, setClues] = useState<ClueSummary[]>([])
  const [pending, setPending] = useState<PendingPlaceholder[]>([])
  const [characters, setCharacters] = useState<CharacterEntry[]>([])
  const [scenes, setScenes] = useState<SceneSummary[]>([])
  const [filter, setFilter] = useState<Filter>('all')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [toast, setToast] = useState('')

  useEffect(() => {
    let alive = true
    void (async () => {
      const [c, p, ch, sc] = await Promise.all([
        gameApi.listClues(),
        gameApi.listPendingPlaceholders(),
        gameApi.listCharacters(),
        gameApi.listScenes(),
      ])
      if (!alive) return
      setClues(c)
      setPending(p)
      setCharacters(ch)
      setScenes(sc)
    })()
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    if (!toast) return
    const id = window.setTimeout(() => setToast(''), 2600)
    return () => window.clearTimeout(id)
  }, [toast])

  const collectedIds = useMemo(() => profile?.collectedClueIds ?? [], [profile])
  const characterName = (id: string) => characters.find((c) => c.id === id)?.name ?? id
  const sceneName = (id: string | null) => (id ? (scenes.find((s) => s.id === id)?.name ?? id) : null)

  const visible = clues.filter((c) =>
    filter === 'all' ? true : filter === 'collected' ? collectedIds.includes(c.id) : !collectedIds.includes(c.id),
  )

  const collect = async (id: string) => {
    if (mode === 'http') {
      setToast('线索由剧情事件发放，不能手动收录')
      return
    }
    setBusyId(id)
    try {
      const r = await gameApi.collectClue(id)
      await refresh()
      setToast(r.idempotent ? '该线索已在档案中，未重复发放' : '已收录到档案')
    } catch (e) {
      setToast(e instanceof Error ? e.message : '收录失败')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <section>
      <h2 className="g-section-title">
        线索档案（已收录 {collectedIds.length} / {clues.length}）
      </h2>
      <p className="g-note">
        {mode === 'http'
          ? '全部线索改写自已发布正文。线索只能由剧情事件发放，是否收录由服务端判定。'
          : '全部线索改写自已发布正文，由剧情事件发放：本地模式记录在本机存档，HTTP 模式由服务端在剧情事件事务中发放。'}
      </p>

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
        <div className="g-empty">
          <p>没有符合条件的线索。</p>
        </div>
      ) : (
        <div className="g-list">
          {visible.map((c) => {
            const collected = collectedIds.includes(c.id)
            const scene = sceneName(c.sceneId)
            return (
              <article className="g-item" key={c.id}>
                <div className="g-item-head">
                  <h3 className="g-item-title">{c.title}</h3>
                  <span className="g-badge">{collected ? '已收录' : '未收录'}</span>
                  <span className="g-item-meta">{c.source}</span>
                </div>
                <p className="g-item-text">{c.summary}</p>
                <div className="g-tags">
                  {scene && <span className="g-tag">场景 · {scene}</span>}
                  {c.relatedCharacterIds.map((id) => (
                    <span className="g-tag" key={id}>
                      人物 · {characterName(id)}
                    </span>
                  ))}
                </div>
                <div className="g-item-actions">
                  {mode === 'http' ? (
                    <button className="g-btn" disabled>
                      {collected ? '已收录' : '由剧情事件获得'}
                    </button>
                  ) : (
                    <button className="g-btn" onClick={() => void collect(c.id)} disabled={collected || busyId === c.id}>
                      {collected ? '已收录' : busyId === c.id ? '收录中…' : '（原型）收录到档案'}
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      <div className="g-panel">
        <h2>待作者确认（{pending.length}）</h2>
        <p className="g-note">以下设定以 pending_author 占位，不进入发布版本，也不在上方显示内容。</p>
        <ul className="g-pending">
          {pending.map((p) => (
            <li key={p.id}>{p.title}</li>
          ))}
        </ul>
      </div>

      {toast && <p className="g-toast">{toast}</p>}
    </section>
  )
}
