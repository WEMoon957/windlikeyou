import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { gameApi } from '../api'
import { bgm } from '../audio'
import type { BgmMood } from '../audio'
import { setRemoteAssets } from '../assets/registry'
import type { AdvanceResult, ChapterNodes, ClueSummary, EndingSummary, NodeChoice, NodeView } from '../api/contract'
import BattleView from '../battle/BattleView'
import { resolveBattleConfig } from '../battle/resolve'
import { toBattleSkill } from '../battle/skills'
import type { BattleSkill } from '../battle/types'
import { findSkill, findSkillResource } from '../content/skills'
import { VnStage } from '../components/vn/VnStage'
import PaywallDialog from '../components/PaywallDialog'
import { useGame } from '../GameContext'
import { telemetry, TELEMETRY_EVENTS } from '../../lib/telemetry'
import { attributionProps } from '../../lib/attribution'
import type { ProductSummary } from '../api/contract'
import '../styles/vn.css'

/** 付费墙错误：HTTP 模式带错误码，本地模式只有文案 */
const isPaywallError = (e: unknown): boolean =>
  (typeof e === 'object' && e !== null && (e as { code?: string }).code === 'PAYWALL_REQUIRED') ||
  (e instanceof Error && e.message.includes('需要解锁'))

const KIND_TO_ACTION = { next: 'continue', choice: 'choice', interact: 'interact' } as const

/**
 * 场景 → 音乐情绪：全游戏共用一首主题曲，只调音量与播放状态，
 * 音频实例由 GameLayout 统一管理，剧情节点里不创建播放器。
 */
const SCENE_MOOD: Record<string, BgmMood> = {
  'scene-tingyu': 'calm',
  'scene-tingyu-night': 'calm',
  'scene-zhaixing': 'calm',
  'scene-zhaixing-qinroom': 'suspense',
  'scene-luofeng': 'suspense',
  'scene-luofeng-night': 'suspense',
  'scene-luofeng-altar': 'suspense',
  'scene-stone-chamber': 'suspense',
  'scene-forbidden-gate': 'climax',
  'scene-palace-hall': 'climax',
  'scene-ruyi': 'dialogue',
  'scene-ruyi-gate': 'dialogue',
  'scene-city': 'dialogue',
  'scene-wusheng-street': 'dialogue',
}

const moodOf = (node: NodeView): BgmMood => {
  if (node.type === 'ending' || node.type === 'chapter_end') return 'ending'
  return (node.sceneId ? SCENE_MOOD[node.sceneId] : undefined) ?? 'dialogue'
}

const visualAssetIds = (node: NodeView | undefined): string[] => {
  const v = node?.visual
  if (!v) return []
  return [v.background, v.illustration, ...(v.characters ?? []).map((c) => c.assetId)].filter((id): id is string => !!id)
}

/**
 * 视觉小说播放器：节点视觉表现全部来自剧情数据（assetId），这里只负责渲染与交互。
 * 任何状态变化（变量、线索、结局、章节完成）都由引擎在 advance 内写入，界面只读。
 */
export default function GameStoryPlayer() {
  const { chapterId } = useParams<{ chapterId: string }>()
  const navigate = useNavigate()
  const { refresh } = useGame()

  const [data, setData] = useState<ChapterNodes | null>(null)
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ending, setEnding] = useState<EndingSummary | null>(null)
  const [toasts, setToasts] = useState<{ id: string; text: string }[]>([])
  const [chapterTitle, setChapterTitle] = useState('')
  /** 对决可用的技能：null 表示还没载入（载入完成前不挂载对决，避免中途重置战局） */
  const [battleSkills, setBattleSkills] = useState<BattleSkill[] | null>(null)
  /** 付费墙：章节被门禁拦下时展示，替代一屏冷冰冰的错误 */
  const [paywall, setPaywall] = useState<{ chapterId: string; product: ProductSummary | null } | null>(null)
  const clueTitles = useRef(new Map<string, string>())
  /** 已发布结局清单：结局卡片按节点自带的结局 id 还原（重玩时服务端不再下发 ending 事件） */
  const endingsRef = useRef<EndingSummary[]>([])

  const resolveEnding = useCallback((node: NodeView | undefined): EndingSummary | null => {
    if (!node?.endingId) return null
    return endingsRef.current.find((e) => e.id === node.endingId) ?? null
  }, [])
  /** 章节载入序号：切换章节时旧请求的响应必须丢弃，否则会覆盖新章节的数据 */
  const loadSeq = useRef(0)
  /** 记录最近一次载入方式，载入失败后“重试”沿用续玩/重开语义 */
  const lastLoadMode = useRef<'resume' | 'restart'>('resume')
  /** 线索 toast 的定时器，卸载时统一清理，避免游离的状态更新 */
  const toastTimers = useRef<number[]>([])

  useEffect(() => {
    const timers = toastTimers.current
    return () => {
      for (const id of timers) window.clearTimeout(id)
      timers.length = 0
    }
  }, [])

  /** 拉取该章节对应的商品，用于付费墙展示价格；拿不到就只展示说明 */
  const showPaywall = useCallback(async (id: string) => {
    const seq = loadSeq.current
    let product: ProductSummary | null = null
    try {
      const catalog = await gameApi.listProducts()
      product = catalog.products.find((p) => p.kind === 'chapter' && p.chapterId === id) ?? null
    } catch {
      product = null
    }
    // 切换章节后，迟到的商品查询结果不能盖到新章节上
    if (seq !== loadSeq.current) return
    setPaywall({ chapterId: id, product })
  }, [])

  const load = useCallback(
    async (mode: 'resume' | 'restart') => {
      if (!chapterId) return
      lastLoadMode.current = mode
      const seq = ++loadSeq.current
      setError(null)
      try {
        // HTTP 模式：先确保会话建立（会话 Cookie 是档案与节点读取的前提）
        if (gameApi.mode === 'http') {
          await gameApi.getSession().catch(() => undefined)
        }
        const [nodes, clues, chapters, endings] = await Promise.all([
          gameApi.listNodes(chapterId),
          gameApi.listClues().catch(() => [] as ClueSummary[]),
          gameApi.listChapters().catch(() => []),
          gameApi.listEndings().catch(() => [] as EndingSummary[]),
          gameApi
            .listAssets()
            .then(setRemoteAssets)
            .catch(() => undefined),
        ])
        if (seq !== loadSeq.current) return
        for (const c of clues) clueTitles.current.set(c.id, c.title)
        endingsRef.current = endings
        const summary = chapters.find((c) => c.id === nodes.chapterId)
        setChapterTitle(summary ? `${summary.number}　${summary.title}` : nodes.chapterId)
        const entry = nodes.nodes.find((n) => n.entry) ?? nodes.nodes[0]
        if (!entry) throw new Error('章节没有可玩节点')

        let startId = entry.id
        if (mode === 'resume') {
          const profile = await gameApi.getProfile()
          if (seq !== loadSeq.current) return
          if (profile.currentChapterId === nodes.chapterId && profile.currentNodeId) {
            const resumed = nodes.nodes.find((n) => n.id === profile.currentNodeId)
            if (resumed) startId = resumed.id
          }
        }
        setData(nodes)
        setPaywall(null)
        setCurrentId(startId)
        telemetry.track(
          TELEMETRY_EVENTS.chapterStart,
          { mode: gameApi.mode, ...attributionProps() },
          nodes.chapterId,
        )
        // 续玩直接落在结局节点时没有推进事件，结局卡片按节点自带的结局 id 还原
        setEnding(resolveEnding(nodes.nodes.find((n) => n.id === startId)))
        setToasts([])
      } catch (e) {
        if (seq !== loadSeq.current) return
        if (isPaywallError(e)) {
          void showPaywall(chapterId)
          return
        }
        setError(e instanceof Error ? e.message : '章节载入失败')
      }
    },
    [chapterId, showPaywall],
  )

  useEffect(() => {
    void load('resume')
  }, [load])

  const current = useMemo(
    () => (data && currentId ? data.nodes.find((n) => n.id === currentId) ?? null : null),
    [currentId, data],
  )

  /** 当前节点是否带对决：版本、结果选项都核对过才成立，否则按普通剧情节点渲染 */
  const battle = useMemo(
    () =>
      data && current
        ? resolveBattleConfig({ chapterId: data.chapterId, chapterVersion: data.version, node: current })
        : null,
    [current, data],
  )

  const adjacentAssetIds = useMemo(() => {
    if (!data || !current) return []
    const ids = new Set<string>()
    for (const choice of current.choices) {
      const target = choice.target ? data.nodes.find((n) => n.id === choice.target) : undefined
      for (const id of visualAssetIds(target)) ids.add(id)
    }
    return [...ids]
  }, [current, data])

  // 节点切换时只调整音乐情绪（淡出 / 淡入由音频管理器负责）；对决用最紧张的一档
  useEffect(() => {
    if (!current) return
    bgm.setMood(battle ? 'climax' : moodOf(current))
  }, [battle, current])

  // 离开播放器后回到平静档，避免把上一场的情绪带进大厅与其他页面
  useEffect(() => () => bgm.setMood('calm'), [])

  // 对决出现时载入玩家技能：技能数值已与角色数值联动，载入失败按没有技能处理
  useEffect(() => {
    if (!battle) {
      setBattleSkills(null)
      return
    }
    let cancelled = false
    setBattleSkills(null)
    void gameApi
      .listMySkills()
      .then((list) => {
        if (!cancelled) setBattleSkills(list.map(toBattleSkill))
      })
      .catch(() => {
        if (!cancelled) setBattleSkills([])
      })
    return () => {
      cancelled = true
    }
  }, [battle])

  const onAction = useCallback(
    async (choice: NodeChoice): Promise<boolean> => {
      if (!data || !currentId || busy) return false
      setBusy(true)
      setError(null)
      try {
        const result: AdvanceResult = await gameApi.advance({
          chapterId: data.chapterId,
          chapterVersion: data.version,
          nodeId: currentId,
          action: { type: KIND_TO_ACTION[choice.kind], targetId: choice.id },
        })
        setData((prev) =>
          prev ? { ...prev, nodes: prev.nodes.map((n) => (n.id === result.node.id ? result.node : n)) } : prev,
        )
        setCurrentId(result.node.id)
        // 结局已解锁过（例如重玩）时服务端不再下发 ending，按节点自带的结局 id 兜底
        setEnding(result.ending ?? resolveEnding(result.node))
        if (result.chapterCompleted) {
          telemetry.track(TELEMETRY_EVENTS.chapterComplete, { mode: gameApi.mode }, result.state.chapterId)
        }
        for (const event of result.events) {
          if (event.type === 'ending_unlocked') {
            telemetry.track(TELEMETRY_EVENTS.endingUnlocked, { endingId: event.endingId }, result.state.chapterId)
          }
        }

        // 线索、技能解锁与资源获得都给出提示：技能与资源是玩家推进的直接反馈
        const items = [
          ...result.events
            .filter((e) => e.type === 'clue_granted')
            .map((e) => ({
              id: `${result.eventId}-clue-${e.clueId}`,
              text: `获得线索：${clueTitles.current.get(e.clueId) ?? e.clueId}`,
            })),
          ...result.events
            .filter((e) => e.type === 'skill_unlocked')
            .map((e) => ({
              id: `${result.eventId}-skill-${e.skillId}`,
              text: `领悟技能：${findSkill(e.skillId)?.name ?? e.skillId}`,
            })),
          ...result.events
            .filter((e) => e.type === 'resource_granted')
            .map((e) => ({
              id: `${result.eventId}-resource-${e.code}`,
              text: `获得${findSkillResource(e.code)?.name ?? e.code} ×${e.amount}`,
            })),
        ]
        if (items.length > 0) {
          setToasts((prev) => [...prev, ...items])
          const timer = window.setTimeout(() => {
            setToasts((prev) => prev.filter((t) => !items.some((i) => i.id === t.id)))
          }, 4200)
          toastTimers.current.push(timer)
        }
        void refresh()
        return true
      } catch (e) {
        if (isPaywallError(e)) {
          setError(null)
          void showPaywall(data.chapterId)
          return false
        }
        setError(e instanceof Error ? e.message : '推进失败')
        return false
      } finally {
        setBusy(false)
      }
    },
    [busy, currentId, data, refresh, showPaywall],
  )

  /** 对决结束：提交胜负对应的选项；失败时返回 false，结算页只重试提交 */
  const onBattleFinish = useCallback(
    async (outcome: 'win' | 'lose'): Promise<boolean> => {
      const choice = current?.choices.find((c) => c.id === battle?.outcomes[outcome])
      if (!choice) return false
      return onAction(choice)
    },
    [battle, current, onAction],
  )

  if (paywall) {
    // 付费墙自带说明与操作按钮，底层不再重复渲染文案，避免与弹窗叠字
    return (
      <div className="vn-root vn-message">
        <PaywallDialog
          chapterId={paywall.chapterId}
          product={paywall.product}
          onClose={() => navigate('/game/story')}
        />
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="vn-root vn-message" role="alert">
        <p>{error}</p>
        <button type="button" className="vn-btn is-primary" onClick={() => void load(lastLoadMode.current)}>
          重试
        </button>
        <button type="button" className="vn-btn" onClick={() => navigate('/game/story')}>
          返回章节列表
        </button>
      </div>
    )
  }

  if (!data || !current) {
    return (
      <div className="vn-root vn-message">
        <p>载入剧情中…</p>
      </div>
    )
  }

  if (battle) {
    if (battleSkills === null) {
      return (
        <div className="vn-root vn-message">
          <p>载入对决中…</p>
        </div>
      )
    }
    return (
      <>
        <BattleView
          key={`${data.chapterId}:${current.id}`}
          config={battle}
          intro={current.text}
          chapterTitle={chapterTitle}
          busy={busy}
          skills={battleSkills}
          onFinish={onBattleFinish}
          onExit={() => navigate('/game/story')}
        />
        {error ? (
          <div className="vn-toast is-error" role="alert">
            {error}
          </div>
        ) : null}
      </>
    )
  }

  return (
    <>
      <VnStage
        chapterTitle={chapterTitle}
        node={current}
        busy={busy}
        ending={ending}
        adjacentAssetIds={adjacentAssetIds}
        onAction={onAction}
        onExit={() => navigate('/game/story')}
        onReplay={() => void load('restart')}
      />
      {error ? (
        <div className="vn-toast is-error" role="alert">
          {error}
        </div>
      ) : null}
      {toasts.map((t) => (
        <div className="vn-toast" key={t.id} role="status">
          {t.text}
        </div>
      ))}
    </>
  )
}
