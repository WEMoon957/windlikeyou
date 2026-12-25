/**
 * 封面 3D 枫叶的纯逻辑：叶子参数、运动步进、景深分档与能力判定。
 *
 * 这里不依赖 three，也不碰 DOM——渲染在 components/MapleLeaves3D.tsx，
 * 逻辑可以脱离 WebGL 单测。
 */
import { LEAF_COLORS } from './mapleLeaf'

export interface LeafSeed {
  /** 水平位置，归一化到 [-1, 1] */
  x: number
  /** 垂直位置，归一化到 [-1, 1]，向上为正 */
  y: number
  /** 深度：0 = 最远，1 = 最近 */
  z: number
  /** 叶片尺寸（世界单位） */
  size: number
  /** 每秒下落距离（归一化单位） */
  vy: number
  /** 每秒水平漂移 */
  vx: number
  /** 三轴旋转角（弧度） */
  rx: number
  ry: number
  rz: number
  /** 三轴角速度（弧度/秒） */
  vrx: number
  vry: number
  vrz: number
  /** 摆动相位与幅度 */
  sway: number
  swayAmp: number
  /** 颜色下标，对应 mapleLeaf 的色板 */
  colorIndex: number
}

/** 桌面端叶子数量；移动端走 2D 兜底，这里的数量只用于 3D */
export const LEAF_COUNT_DESKTOP = 46
export const LEAF_COUNT_COMPACT = 22

/** 单帧最大步长（秒）：切回标签页时不会瞬移 */
export const MAX_STEP = 1 / 20

const SWAY_SPEED = 0.75
const SWAY_DRIFT = 0.05
/** 越界阈值：略大于 1，让叶子完全飘出画面再重生 */
const EDGE = 1.18

export type LeafBand = 'far' | 'mid' | 'near'

/** 按深度分三档，各档用不同的透明度与明度，做出景深感 */
export function bandOf(z: number): LeafBand {
  if (z < 0.4) return 'far'
  if (z < 0.75) return 'mid'
  return 'near'
}

export function leafCountFor(compact: boolean): number {
  return compact ? LEAF_COUNT_COMPACT : LEAF_COUNT_DESKTOP
}

/** 只有「支持 WebGL + 未要求减少动效 + 非移动端」才用 3D，其余一律退回 Canvas 2D */
export function canUseLeaves3D(env: {
  webgl: boolean
  reduceMotion: boolean
  compact: boolean
}): boolean {
  return env.webgl && !env.reduceMotion && !env.compact
}

/** 生成一批叶子；同一个 rand 总是得到同一批，便于单测 */
export function createLeafSeeds(count: number, rand: () => number = Math.random): LeafSeed[] {
  return Array.from({ length: count }, () => {
    const z = rand()
    return {
      x: rand() * 2 - 1,
      y: rand() * 2 - 1,
      z,
      // 近处的叶子更大：透视之外再叠一点尺寸差，层次更明显
      size: 0.34 + z * 0.5 + rand() * 0.18,
      vy: 0.1 + rand() * 0.16,
      vx: (rand() - 0.5) * 0.06,
      rx: rand() * Math.PI * 2,
      ry: rand() * Math.PI * 2,
      rz: rand() * Math.PI * 2,
      vrx: (rand() - 0.5) * 1.6,
      vry: (rand() - 0.5) * 1.6,
      vrz: (rand() - 0.5) * 0.9,
      sway: rand() * Math.PI * 2,
      swayAmp: 0.4 + rand() * 0.9,
      colorIndex: Math.floor(rand() * LEAF_COLORS.length),
    }
  })
}

/**
 * 推进一步：下落、摆动、翻转；飘出画面后回到顶部重新落下。
 * 就地更新并返回同一个对象（每帧调用，避免产生垃圾）。
 */
export function stepLeaf(leaf: LeafSeed, dt: number): LeafSeed {
  const step = Math.min(Math.max(dt, 0), MAX_STEP)
  leaf.sway += SWAY_SPEED * step
  leaf.y -= leaf.vy * step
  leaf.x += (leaf.vx + Math.sin(leaf.sway) * leaf.swayAmp * SWAY_DRIFT) * step
  leaf.rx += leaf.vrx * step
  leaf.ry += leaf.vry * step
  leaf.rz += leaf.vrz * step

  if (leaf.y < -EDGE) leaf.y = EDGE
  if (leaf.x < -EDGE) leaf.x = EDGE
  else if (leaf.x > EDGE) leaf.x = -EDGE
  return leaf
}
