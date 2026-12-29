import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { preloadAssets, resolveAssetUrl } from '../../assets/registry'
import type { EndingSummary, NodeChoice, NodeView } from '../../api/contract'
import { BgmToggleButton } from '../../audio/BgmControls'
import { AssetImage } from './AssetImage'

interface VnStageProps {
  chapterTitle: string
  node: NodeView
  busy: boolean
  ending: EndingSummary | null
  /** 当前节点与相邻节点的资产 id，用于预加载 */
  adjacentAssetIds: string[]
  onAction: (choice: NodeChoice) => void
  onExit: () => void
  onReplay: () => void
}

const TRANSITION_MS: Record<'cut' | 'fade' | 'dissolve', number> = { cut: 0, fade: 650, dissolve: 1100 }

const nodeAssetIds = (node: NodeView | undefined): string[] => {
  if (!node?.visual) return []
  const v = node.visual
  return [v.background, v.illustration, ...(v.characters ?? []).map((c) => c.assetId)].filter(
    (id): id is string => !!id,
  )
}

export function VnStage({
  chapterTitle,
  node,
  busy,
  ending,
  adjacentAssetIds,
  onAction,
  onExit,
  onReplay,
}: VnStageProps) {
  const visual = node.visual ?? {}
  const transition = visual.transition ?? 'fade'
  const illustration = visual.illustration
  const background = visual.background
  const characters = illustration ? [] : visual.characters ?? []

  // ── 背景交叉淡入：保留上一层，淡出后移除 ──
  const [layers, setLayers] = useState<{ current?: string; previous?: string; kind: string }>({
    current: background,
    kind: transition,
  })
  const prevBackground = useRef<string | undefined>(background)
  useEffect(() => {
    if (prevBackground.current === background) return
    const from = prevBackground.current
    prevBackground.current = background
    setLayers({ current: background, previous: from, kind: transition })
    const ms = TRANSITION_MS[transition]
    if (ms === 0) {
      setLayers({ current: background, kind: transition })
      return
    }
    const timer = window.setTimeout(() => setLayers((l) => ({ current: l.current, kind: l.kind })), ms)
    return () => window.clearTimeout(timer)
  }, [background, transition])

  // ── 打字机文本 ──
  const [shown, setShown] = useState(0)
  useEffect(() => {
    // 尊重减少动态效果：直接显示整段文本，不播放打字机
    const reduce = typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (reduce) {
      setShown(node.text.length)
      return
    }
    setShown(0)
    const id = window.setInterval(() => {
      setShown((n) => (n >= node.text.length ? n : n + 1))
    }, 22)
    return () => window.clearInterval(id)
  }, [node.id, node.text])
  const textDone = shown >= node.text.length
  const finishText = useCallback(() => setShown(node.text.length), [node.text.length])

  const choices = useMemo(() => node.choices.filter((c) => c.kind === 'choice'), [node.choices])
  const interacts = useMemo(() => node.choices.filter((c) => c.kind === 'interact'), [node.choices])
  const nexts = useMemo(() => node.choices.filter((c) => c.kind === 'next'), [node.choices])
  const singleNext = nexts.length === 1 && choices.length === 0 && interacts.length === 0 ? nexts[0] : null
  const isEnding = node.type === 'ending' || node.type === 'chapter_end'

  const act = useCallback(
    (choice: NodeChoice) => {
      if (busy || !choice.available) return
      onAction(choice)
    },
    [busy, onAction],
  )

  const handleStageClick = useCallback(() => {
    if (!textDone) {
      finishText()
      return
    }
    if (singleNext) act(singleNext)
  }, [act, finishText, singleNext, textDone])

  // 键盘：回车 / 空格继续
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Enter' && e.key !== ' ') return
      // 焦点在按钮/链接上时，Enter 与空格属于该控件：不能顺带推进剧情
      const target = e.target
      if (target instanceof HTMLElement && target.closest('button,a,input,select,textarea,[role="button"]')) return
      // 正文还在逐字出现：键盘只把正文补全，选项与结局卡片要等正文出完才出现
      if (!textDone) {
        e.preventDefault()
        finishText()
        return
      }
      // 有选项、调查或结局时，键盘不替玩家做选择
      if (choices.length > 0 || interacts.length > 0 || isEnding) return
      e.preventDefault()
      handleStageClick()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [choices.length, finishText, handleStageClick, interacts.length, isEnding, textDone])

  // ── 预加载：当前节点 + 相邻节点 ──
  useEffect(() => {
    void preloadAssets([...nodeAssetIds(node), ...adjacentAssetIds].map(resolveAssetUrl))
  }, [node, adjacentAssetIds])

  const nameplateUrl = resolveAssetUrl('ui-nameplate')
  const paperUrl = resolveAssetUrl('ui-paper-texture')
  const anySpeaking = characters.some((c) => c.speaking)

  return (
    <div className="vn-root" data-node={node.id} data-origin={node.origin ?? 'canon'}>
      <header className="vn-topbar">
        <button type="button" className="vn-topbar-btn" onClick={onExit}>
          返回章节
        </button>
        <span className="vn-topbar-title">{chapterTitle}</span>
        <div className="vn-topbar-actions">
          <BgmToggleButton />
          <span className="vn-topbar-tag">{node.origin === 'original' ? '原创分支' : '正史'}</span>
        </div>
      </header>

      <div
        className={`vn-stage ${illustration ? 'has-illustration' : ''} ${visual.dim ? 'is-dim' : ''}`}
        onClick={handleStageClick}
        role="presentation"
      >
        {/* 背景层：两层交叉淡入 */}
        <div className="vn-bg" aria-hidden="true">
          {layers.previous ? (
            <div className={`vn-bg-layer is-previous t-${layers.kind}`}>
              <AssetImage assetId={layers.previous} className="vn-bg-img" decorative />
            </div>
          ) : null}
          <div className={`vn-bg-layer is-current t-${layers.kind}`}>
            {layers.current ? (
              <AssetImage assetId={layers.current} className="vn-bg-img" decorative />
            ) : (
              <div className="vn-bg-empty" />
            )}
          </div>
          <div className="vn-vignette" />
        </div>

        {/* 关键插画：全屏 */}
        {illustration ? (
          <div className="vn-ill" key={illustration}>
            <AssetImage assetId={illustration} className="vn-ill-img" />
          </div>
        ) : null}

        {/* 人物立绘分层：多人物同屏 + 位置 + 说话者高亮 */}
        <div className="vn-chars" aria-hidden="true">
          {characters.map((c) => (
            <div
              key={c.characterId}
              className={`vn-char pos-${c.position} ${c.speaking ? 'is-speaking' : ''} ${
                anySpeaking && !c.speaking ? 'is-dimmed' : ''
              }`}
            >
              <AssetImage assetId={c.assetId} className="vn-char-img" decorative />
            </div>
          ))}
        </div>

        {/* 选项与调查 */}
        {textDone && (choices.length > 0 || interacts.length > 0) ? (
          <div className="vn-choices" onClick={(e) => e.stopPropagation()}>
            {choices.map((c) => (
              <button
                key={c.id}
                type="button"
                className="vn-choice"
                disabled={busy || !c.available}
                title={c.available ? undefined : '当前条件不满足'}
                onClick={() => act(c)}
              >
                {c.label}
                {c.available ? null : <span className="vn-choice-lock">条件未满足</span>}
              </button>
            ))}
            {interacts.map((c) => (
              <button
                key={c.id}
                type="button"
                className="vn-choice is-interact"
                disabled={busy || !c.available}
                onClick={() => act(c)}
              >
                调查：{c.label}
              </button>
            ))}
          </div>
        ) : null}

        {/* 结局卡片 */}
        {isEnding && textDone ? (
          <div className="vn-ending" onClick={(e) => e.stopPropagation()}>
            <p className="vn-ending-kicker">{ending?.kind ?? '章节完'}</p>
            <h2 className="vn-ending-title">{ending?.title ?? '章节结束'}</h2>
            {ending?.description ? <p className="vn-ending-text">{ending.description}</p> : null}
            <div className="vn-ending-actions">
              <button type="button" className="vn-btn" onClick={onReplay}>
                再走一遍
              </button>
              <button type="button" className="vn-btn is-primary" onClick={onExit}>
                回到章节列表
              </button>
            </div>
          </div>
        ) : null}

        {/* 对话框与姓名牌 */}
        <div
          className="vn-dialog"
          style={paperUrl ? { backgroundImage: `linear-gradient(to top, rgba(10,12,20,.94), rgba(10,12,20,.8)), url(${paperUrl})` } : undefined}
          onClick={(e) => {
            e.stopPropagation()
            handleStageClick()
          }}
        >
          {node.speakerName ? (
            <span
              className={`vn-nameplate ${nameplateUrl ? 'has-plate' : ''}`}
              style={nameplateUrl ? { backgroundImage: `url(${nameplateUrl})` } : undefined}
            >
              {node.speakerName}
            </span>
          ) : null}
          <p className="vn-sr-only" aria-live="polite" aria-atomic="true">
            {node.speakerName ? `${node.speakerName}：` : ''}
            {node.text}
          </p>
          <p className={`vn-text ${node.speaker ? '' : 'is-narration'}`} aria-hidden="true">
            {node.text.slice(0, shown)}
            {textDone ? null : <span className="vn-caret" aria-hidden="true" />}
          </p>
          {singleNext && textDone ? (
            <span className="vn-next-hint" aria-hidden="true">
              点击继续
            </span>
          ) : null}
        </div>
      </div>
    </div>
  )
}
