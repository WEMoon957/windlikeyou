import { useCallback } from 'react'
import { gameApi } from '../api'
import type { EndingSummary } from '../api/contract'
import { resolveAssetUrl } from '../assets/registry'
import { GameEmpty, GameError, GameLoading } from '../components/AsyncState'
import { useAsyncResource } from '../hooks/useAsyncResource'
import { gameModeCopy } from '../modeCopy'
import ShareButton from '../components/ShareButton'

export default function GameEndings() {
  const copy = gameModeCopy(gameApi.mode)
  const {
    data,
    loading,
    error,
    reload,
  } = useAsyncResource(
    useCallback(async () => {
      const [items, unlockedIds] = await Promise.all([gameApi.listEndings(), gameApi.listMyEndings()])
      return { items, unlockedIds }
    }, []),
    [],
    { fallbackError: '结局收藏载入失败' },
  )
  const items: EndingSummary[] = data?.items ?? []
  const unlockedIds = data?.unlockedIds ?? []
  // 只展示已解锁的结局：未解锁的保留位置，用问号占位，不剧透标题与插画
  const unlocked = new Set(unlockedIds)

  return (
    <section>
      <h2 className="g-section-title">
        结局收藏{loading || error ? '' : `（已解锁 ${unlockedIds.length} / ${items.length}）`}
      </h2>

      {loading ? (
        <GameLoading label="正在读取结局收藏…" />
      ) : error ? (
        <GameError title={copy.loadErrorTitle} message={error} onRetry={() => void reload()} />
      ) : items.length === 0 ? (
        <GameEmpty title="尚无已发布的结局。" note="结局由剧情分支解锁，随章节发布后进入本列表。" />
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
                {isUnlocked ? (
                  <div className="g-item-actions">
                    <ShareButton
                      title={`《枫国纪事》结局：${e.title}`}
                      text={`我在《枫国纪事》解锁了结局「${e.title}」，一起来看这段故事吧。`}
                      surface="endings"
                      label="分享结局"
                      ariaLabel={`分享结局「${e.title}」`}
                    />
                  </div>
                ) : null}
              </article>
            )
          })}
        </div>
      )}
      <p className="g-note">结局在剧情推进到分支终点时解锁；解锁记录随存档保存。</p>
    </section>
  )
}
