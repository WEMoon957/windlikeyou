import { useCallback, useEffect, useMemo, useReducer, useState } from 'react'
import type { ComponentType } from 'react'
import { BgmToggleButton } from '../audio/BgmControls'
import BattleStage2D from './BattleStage2D'
import { describeClash, MOVE_COPY, PREVIEW_COPY, RULES_COPY } from './copy'
import { battleReducer, canUseSkill, createBattleState } from './machine'
import type { BattleAction, BattleEnding, BattleState } from './machine'
import { canUseMove, DEFAULT_RULES } from './rules'
import { canUseBattle3D, PACE, prefersReducedMotion } from './stage'
import type { BattleBeat, BattleStageProps } from './stage'
import type { BattleConfig, BattleSkill, FighterState, MoveId } from './types'
import './battle.css'

export interface BattleViewProps {
  config: BattleConfig
  /** 开场白：一般用节点正文 */
  intro: string
  chapterTitle: string
  /** 结果正在提交（剧情推进中） */
  busy: boolean
  /** 舞台：auto 先试 3D、不可用退 2D；2d 强制用 2D 舞台（低配设备或调试） */
  stage?: 'auto' | '2d'
  /** 玩家已获得的技能：数值已与角色数值联动；缺省表示没有技能 */
  skills?: BattleSkill[]
  /** 提交胜负；返回 false 或抛错表示没有成功：界面停在结算页，只重试提交，不重打 */
  onFinish: (outcome: 'win' | 'lose') => Promise<boolean>
  onExit: () => void
}

/** 结算文案：按胜负与结算原因给一句话，让玩家知道这一场是怎么分出的 */
const RESULT_TEXT: Record<'won' | 'lost', Record<Exclude<BattleEnding, null>, string>> = {
  won: {
    ko: '对方退入黑暗。',
    rounds: '回合届满，你的伤势更轻。对方退入黑暗。',
    sudden: '决胜一击得手。对方退入黑暗。',
    stuck: '对方退入黑暗。',
  },
  lost: {
    ko: '你支撑不住，只得后撤。',
    rounds: '回合届满，你的伤势更重，只得后撤。',
    sudden: '决胜一击落败，你只得后撤。',
    stuck: '久战不下，你只得后撤。',
  },
}

const BASIC_MOVES: readonly MoveId[] = ['attack', 'guard', 'break']
const KEY_MOVES: readonly MoveId[] = ['attack', 'guard', 'break', 'ultimate']
const MAX = DEFAULT_RULES.maxMomentum

const randomSeed = (): number => {
  const c = globalThis.crypto
  if (c && typeof c.getRandomValues === 'function') return c.getRandomValues(new Uint32Array(1))[0]
  return Math.floor(Math.random() * 0x100000000)
}

const pct = (f: FighterState): number => Math.max(0, Math.min(100, (f.hp / f.maxHp) * 100))

function Pips({ value }: { value: number }) {
  return (
    <span className="bt-pips" role="img" aria-label={`气势 ${value} / ${MAX}`}>
      {Array.from({ length: MAX }, (_, i) => (
        <i key={i} className={`bt-pip ${i < value ? 'is-on' : ''}`} />
      ))}
    </span>
  )
}

function FighterHud({
  name,
  fighter,
  children,
}: {
  name: string
  fighter: FighterState
  children?: React.ReactNode
}) {
  return (
    <>
      <div className="bt-hud-row">
        <span className="bt-name">{name}</span>
        {children}
        <span className="bt-hp">
          {fighter.hp} / {fighter.maxHp}
        </span>
        <Pips value={fighter.momentum} />
      </div>
      <div className="bt-bar">
        <i style={{ width: `${pct(fighter)}%` }} />
      </div>
    </>
  )
}

/**
 * 回合指令对决：竖屏单手操作。
 * 规则与胜负都在 machine / rules 里，这里只负责界面、演出节奏与结果提交。
 */
export default function BattleView({
  config,
  intro,
  chapterTitle,
  busy,
  onFinish,
  onExit,
  stage = 'auto',
  skills = [],
}: BattleViewProps) {
  const reduced = useMemo(prefersReducedMotion, [])
  // 技能在挂载时固定：中途变化的技能列表不会重置已经开打的对决
  const [state, dispatch] = useReducer(
    (s: BattleState, a: BattleAction) => battleReducer(s, a, config),
    undefined,
    () => createBattleState(config, randomSeed(), 1, DEFAULT_RULES, skills),
  )
  const [Stage, setStage] = useState<ComponentType<BattleStageProps>>(() => BattleStage2D)
  const [submitError, setSubmitError] = useState<string | null>(null)

  // 3D 舞台按需加载：代码块下载失败、初始化失败或上下文丢失时，保持 / 退回 2D
  useEffect(() => {
    if (stage === '2d' || !canUseBattle3D()) return
    let cancelled = false
    import('./BattleStage3D')
      .then((mod) => {
        if (!cancelled) setStage(() => mod.default)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [stage])
  const onStageError = useCallback(() => setStage(() => BattleStage2D), [])

  // 演出节奏：演到命中时写入结算，演完进入下一回合或结算页
  useEffect(() => {
    if (state.phase !== 'resolve') return
    const pace = reduced ? PACE.reduced : PACE.full
    const impact = window.setTimeout(() => dispatch({ type: 'impact' }), pace.impact)
    const settle = window.setTimeout(() => dispatch({ type: 'settle' }), pace.done)
    return () => {
      window.clearTimeout(impact)
      window.clearTimeout(settle)
    }
  }, [state.phase, state.round, state.attempt, reduced])

  // 键盘：回车开始，1 / 2 / 3 出招，4 绝技
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (state.phase === 'intro' && e.key === 'Enter') {
        e.preventDefault()
        dispatch({ type: 'start' })
        return
      }
      if (state.phase !== 'choose') return
      const index = ['1', '2', '3', '4'].indexOf(e.key)
      if (index < 0) return
      e.preventDefault()
      dispatch({ type: 'choose', move: KEY_MOVES[index] })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [state.phase])

  const retry = useCallback(() => {
    setSubmitError(null)
    dispatch({ type: 'retry', seed: randomSeed() })
  }, [])

  const submit = useCallback(
    async (outcome: 'win' | 'lose') => {
      setSubmitError(null)
      try {
        const ok = await onFinish(outcome)
        if (!ok) setSubmitError('结果没有提交成功，请再试一次。')
      } catch {
        setSubmitError('结果没有提交成功，请再试一次。')
      }
    },
    [onFinish],
  )

  const beat: BattleBeat | null =
    state.phase === 'resolve' && state.lastClash
      ? { id: state.attempt * 1000 + state.round, ...state.lastClash }
      : null

  const canChoose = state.phase === 'choose' && !busy
  const ultimateReady = canUseMove('ultimate', state.player)
  const won = state.phase === 'won'
  const log = state.lastClash
    ? describeClash(state.lastClash.clash, state.lastClash.playerMove, state.lastClash.enemyMove)
    : ''
  const intent =
    state.phase === 'choose'
      ? `意图：${PREVIEW_COPY[state.preview]}`
      : state.lastClash
        ? `出手：${MOVE_COPY[state.lastClash.enemyMove].name}`
        : '意图：——'
  const roundLabel = state.suddenDeath ? '决胜回合' : `第 ${state.round} / ${config.maxRounds} 回合`

  return (
    <div className="bt-root" data-phase={state.phase}>
      <header className="vn-topbar">
        <button type="button" className="vn-topbar-btn" onClick={onExit}>
          返回章节
        </button>
        <span className="vn-topbar-title">
          {chapterTitle} · {config.title}
        </span>
        <div className="vn-topbar-actions">
          <BgmToggleButton />
          <span className="vn-topbar-tag">对决</span>
        </div>
      </header>

      <div className="bt-arena">
        <Stage config={config} beat={beat} onError={onStageError} />

        <section className="bt-hud bt-hud-enemy" aria-label={`${config.enemy.name}的状态`}>
          <FighterHud name={config.enemy.name} fighter={state.enemy} />
          <p className={`bt-intent ${state.phase === 'choose' && state.read ? 'is-read' : ''}`}>
            {intent}
            {state.phase === 'choose' && state.read ? '（对方盯上了你的路数）' : ''}
          </p>
        </section>

        <p className="bt-log" aria-live="polite">
          {log}
        </p>
      </div>

      <div className="bt-panel">
        <section className="bt-hud bt-hud-player" aria-label={`${config.player.name}的状态`}>
          <FighterHud name={config.player.name} fighter={state.player}>
            <span className="bt-round">{roundLabel}</span>
          </FighterHud>
        </section>

        <button
          type="button"
          className={`bt-move bt-ultimate ${ultimateReady ? 'is-ready' : ''}`}
          disabled={!canChoose || !ultimateReady}
          onClick={() => dispatch({ type: 'choose', move: 'ultimate' })}
        >
          <span className="bt-move-label">{MOVE_COPY.ultimate.label}</span>
          <span className="bt-move-text">
            <span className="bt-move-name">{MOVE_COPY.ultimate.name}</span>
            <span className="bt-move-hint">
              {ultimateReady ? MOVE_COPY.ultimate.hint : `气势 ${state.player.momentum} / ${MAX}，蓄满可用`}
            </span>
          </span>
        </button>

        {state.skills.length > 0 ? (
          <div className="bt-skills" role="group" aria-label="技能">
            {state.skills.map((skill) => {
              const left = state.cooldowns[skill.id] ?? 0
              const usable = canChoose && canUseSkill(state, skill.id)
              return (
                <button
                  key={skill.id}
                  type="button"
                  className={`bt-move bt-skill ${left > 0 ? 'is-cooling' : ''}`}
                  disabled={!usable}
                  onClick={() => dispatch({ type: 'choose', move: skill.base, skillId: skill.id })}
                >
                  <span className="bt-move-label">技</span>
                  <span className="bt-move-text">
                    <span className="bt-move-name">{skill.name}</span>
                    <span className="bt-move-hint">
                      {left > 0
                        ? `冷却 ${left} 回合`
                        : `${MOVE_COPY[skill.base].name} · 伤害 +${skill.damage}${skill.heal > 0 ? ` · 治疗 +${skill.heal}` : ''}`}
                    </span>
                  </span>
                </button>
              )
            })}
          </div>
        ) : null}

        <div className="bt-moves">
          {BASIC_MOVES.map((move) => (
            <button
              key={move}
              type="button"
              className={`bt-move bt-${move}`}
              disabled={!canChoose}
              onClick={() => dispatch({ type: 'choose', move })}
            >
              <span className="bt-move-label">{MOVE_COPY[move].label}</span>
              <span className="bt-move-text">
                <span className="bt-move-name">{MOVE_COPY[move].name}</span>
                <span className="bt-move-hint">{MOVE_COPY[move].hint}</span>
              </span>
            </button>
          ))}
        </div>
      </div>

      {state.phase === 'intro' ? (
        <div className="bt-overlay">
          <p className="bt-kicker">{config.title}</p>
          {intro ? <p className="bt-intro-text">{intro}</p> : null}
          <ul className="bt-rules">
            {RULES_COPY.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
          <button type="button" className="vn-btn is-primary" onClick={() => dispatch({ type: 'start' })}>
            拔剑
          </button>
        </div>
      ) : null}

      {won || state.phase === 'lost' ? (
        <div className="bt-overlay">
          <p className="bt-result-mark">{won ? '胜' : '败'}</p>
          <h2 className="bt-result-title">{won ? `击退了${config.enemy.name}` : '力竭'}</h2>
          <p className="bt-result-text">
            {RESULT_TEXT[won ? 'won' : 'lost'][state.ending ?? 'ko']}
          </p>
          {submitError ? (
            <p className="bt-result-error" role="alert">
              {submitError}
            </p>
          ) : null}
          <div className="bt-result-actions">
            {won ? (
              <button type="button" className="vn-btn is-primary" disabled={busy} onClick={() => void submit('win')}>
                继续
              </button>
            ) : (
              <>
                <button type="button" className="vn-btn is-primary" disabled={busy} onClick={retry}>
                  再战
                </button>
                <button type="button" className="vn-btn" disabled={busy} onClick={() => void submit('lose')}>
                  认输
                </button>
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  )
}
