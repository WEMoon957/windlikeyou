import { useCallback, useState } from 'react'
import { asset } from '../../lib/asset'
import { gameApi } from '../api'
import { GameEmpty, GameError, GameLoading } from '../components/AsyncState'
import { useAsyncResource } from '../hooks/useAsyncResource'
import { gameModeCopy } from '../modeCopy'

export default function GameCharacters() {
  const copy = gameModeCopy(gameApi.mode)
  const [openId, setOpenId] = useState<string | null>(null)
  const {
    data,
    loading,
    error,
    reload,
  } = useAsyncResource(useCallback(() => gameApi.listCharacters(), []), [], {
    fallbackError: '角色资料载入失败',
  })
  const items = data ?? []

  return (
    <section>
      <h2 className="g-section-title">
        角色图鉴{loading || error ? '' : `（${items.length}）`}
      </h2>
      <p className="g-note">点击卡片展开人物经历。解锁条件待作者确认，当前全部开放。</p>

      {loading ? (
        <GameLoading label="正在读取角色图鉴…" />
      ) : error ? (
        <GameError title={copy.loadErrorTitle} message={error} onRetry={() => void reload()} />
      ) : items.length === 0 ? (
        <GameEmpty title="暂无角色资料" note="角色资料发布后会出现在这里。" />
      ) : (
        <div className="g-chars">
          {items.map((c) => {
            const open = openId === c.id
            return (
              <article className={`g-char${open ? ' open' : ''}`} key={c.id}>
                <button
                  type="button"
                  className="g-char-toggle"
                  onClick={() => setOpenId(open ? null : c.id)}
                  aria-expanded={open}
                >
                  <span className="g-char-thumb">
                    <img src={asset(c.image)} alt={`${c.name}立绘`} width={1350} height={1800} loading="lazy" />
                  </span>
                  <span className="g-char-body">
                    <span className="g-char-name">{c.name}</span>
                    <span className="g-char-identity">{c.identity}</span>
                    <span className="g-char-short">{c.short}</span>
                    <span className="g-char-more">{open ? '收起 ▲' : '展开 ▼'}</span>
                  </span>
                </button>

                {open && (
                  <div className="g-char-detail">
                    {c.quote && <blockquote className="g-quote">「{c.quote}」</blockquote>}
                    {c.bio.map((p, i) => (
                      <p key={i}>{p}</p>
                    ))}
                    <div className="g-tags">
                      {c.keywords.map((k) => (
                        <span className="g-tag" key={k}>
                          {k}
                        </span>
                      ))}
                    </div>
                    <p className="g-note">
                      阵营：{c.faction} · {c.appear}
                    </p>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
