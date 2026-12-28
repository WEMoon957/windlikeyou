import { useCallback } from 'react'
import { Link } from 'react-router-dom'
import { asset } from '../../lib/asset'
import { gameApi } from '../api'
import { resolveAssetAlt, resolveAssetUrl } from '../assets/registry'
import { GameEmpty, GameError, GameLoading } from '../components/AsyncState'
import { useAsyncResource } from '../hooks/useAsyncResource'
import { gameModeCopy } from '../modeCopy'

export default function GameStory() {
  const copy = gameModeCopy(gameApi.mode)
  const {
    data,
    loading,
    error,
    reload,
  } = useAsyncResource(useCallback(() => gameApi.listChapters(), []), [], {
    fallbackError: '章节列表载入失败',
  })
  const items = data ?? []

  return (
    <section>
      <h2 className="g-section-title">章节列表</h2>
      <p className="g-note">
        已开放的可玩章节以视觉小说形式呈现：场景背景、人物立绘、关键插画与分支选项都由剧情数据驱动。其余章节待作者确认改编内容。
      </p>

      {loading ? (
        <GameLoading label="正在读取章节…" />
      ) : error ? (
        <GameError title={copy.loadErrorTitle} message={error} onRetry={() => void reload()} />
      ) : items.length === 0 ? (
        <GameEmpty title="暂无已发布的章节" note="章节发布后会出现在这里。" />
      ) : (
        <div className="g-list">
          {items.map((c) => {
            const coverUrl = resolveAssetUrl(c.coverAssetId) ?? asset(c.cover)
            const coverAlt = c.coverAssetId ? resolveAssetAlt(c.coverAssetId, c.coverAlt) : c.coverAlt
            const locked = c.unlocked === false
            return (
              <article className="g-item" key={c.id}>
                <div className="g-chapter">
                  <img className="g-chapter-cover" src={coverUrl} alt={coverAlt} width={1920} height={1080} loading="lazy" />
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
                      {c.playable && !locked ? (
                        <Link className="g-btn" to={`/game/story/${c.id}/play`}>
                          进入剧情
                        </Link>
                      ) : (
                        <button className="g-btn" disabled>
                          {locked ? '尚未解锁' : '暂未开放'}
                        </button>
                      )}
                      <Link className="g-btn" to={`/story/${c.sourceChapterId}`}>
                        阅读原文
                      </Link>
                    </div>
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}
    </section>
  )
}
