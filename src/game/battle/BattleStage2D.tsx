import type { CSSProperties } from 'react'
import { AssetImage } from '../components/vn/AssetImage'
import { SHADOW_FILL, SHADOW_PATHS, SHADOW_RIM, SHADOW_VIEWBOX } from './shadowFigure'
import { beatKind, moveMotion, planFx } from './stage'
import type { BattleStageProps, FxEvent } from './stage'

/** 黑影剪影（SVG 版，与 3D 舞台共用同一组路径） */
function ShadowFigure() {
  return (
    <svg
      className="bt-shadow-svg"
      viewBox={`0 ${SHADOW_VIEWBOX.width} ${SHADOW_VIEWBOX.height}`}
      preserveAspectRatio="xMidYMax meet"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="bt-shadow-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={SHADOW_FILL[0]} />
          <stop offset="1" stopColor={SHADOW_FILL[1]} />
        </linearGradient>
      </defs>
      {Object.values(SHADOW_PATHS).map((d) => (
        <path key={d} d={d} fill="url(#bt-shadow-fill)" stroke={SHADOW_RIM} strokeWidth="1.6" strokeLinejoin="round" />
      ))}
    </svg>
  )
}

/** 特效落点：与 3D 舞台的站位对应（玩家左下、对手右上、中点） */
const WHERE: Record<FxEvent['where'], { left: string; top: string }> = {
  player: { left: '34%', top: '58%' },
  enemy: { left: '66%', top: '40%' },
  mid: { left: '52%', top: '46%' },
}

function Fx({ event }: { event: FxEvent }) {
  const style = {
    left: WHERE[event.where].left,
    top: WHERE[event.where].top,
    animationDelay: `${event.at}ms`,
  } as CSSProperties
  return <i className={`bt-fx bt-fx-${event.type} by-${event.by} ${event.variant ?? ''}`} style={style} />
}

/**
 * 2D 舞台：背景图 + 双方立绘 / 剪影 + CSS 演出。
 * 它既是 3D 不可用时的兜底，也是要求减少动效时的默认舞台。
 * 招式幅度与特效计划与 3D 舞台共用（stage.moveMotion / stage.planFx）。
 */
export default function BattleStage2D({ config, beat }: BattleStageProps) {
  const kind = beatKind(beat)
  const focus = config.backgroundFocus ?? { x: 0.5, y: 0.5 }
  const style = {
    '--bt-focus-x': `${focus.x * 100}%`,
    '--bt-focus-y': `${focus.y * 100}%`,
  } as CSSProperties
  const events = beat ? planFx(beat) : []
  const motion = beat
    ? ({
        '--p-lunge': String(moveMotion(beat.playerMove).lunge),
        '--p-rise': String(moveMotion(beat.playerMove).rise),
        '--p-lean': String(moveMotion(beat.playerMove).lean),
        '--e-lunge': String(moveMotion(beat.enemyMove).lunge),
        '--e-rise': String(moveMotion(beat.enemyMove).rise),
        '--e-lean': String(moveMotion(beat.enemyMove).lean),
      } as CSSProperties)
    : undefined

  const fighter = (side: 'player' | 'enemy') => {
    const who = config[side]
    return who.assetId ? (
      <AssetImage assetId={who.assetId} className={`bt-sprite ${who.flip ? 'is-flipped' : ''}`} decorative />
    ) : (
      <ShadowFigure />
    )
  }

  return (
    <div className="bt-stage bt-stage-2d" data-kind={kind} style={style}>
      <AssetImage assetId={config.backgroundAssetId} className="bt-bg" decorative />
      <div className="bt-vignette" aria-hidden="true" />
      {/* key 随出招变化：每次交手都重新挂载，CSS 动画才会重播 */}
      <div className="bt-actors" key={beat?.id ?? 'idle'} style={motion} aria-hidden="true">
        <div className="bt-actor bt-foe">{fighter('enemy')}</div>
        <div className="bt-actor bt-me">{fighter('player')}</div>
        {events.map((event, i) => (
          <Fx key={`${event.type}-${i}`} event={event} />
        ))}
      </div>
    </div>
  )
}
