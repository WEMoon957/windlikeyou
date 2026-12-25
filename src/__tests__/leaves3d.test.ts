/**
 * 封面 3D 枫叶的纯逻辑：数量、能力判定、景深分档、运动步进。
 * 渲染（WebGL）不在单测范围内，这里只验证不依赖浏览器的部分。
 */
import { describe, expect, it } from 'vitest'
import {
  LEAF_COUNT_COMPACT,
  LEAF_COUNT_DESKTOP,
  MAX_STEP,
  bandOf,
  canUseLeaves3D,
  createLeafSeeds,
  leafCountFor,
  stepLeaf,
} from '../lib/leaves3d'
import type { LeafSeed } from '../lib/leaves3d'
import { LEAF_COLORS } from '../lib/mapleLeaf'

/** 可复现的伪随机：同一个种子总是同一串数 */
const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296
  return seed / 4294967296
}

const leaf = (over: Partial<LeafSeed> = {}): LeafSeed => ({
  x: 0,
  y: 0,
  z: 0.5,
  size: 0.6,
  vy: 0.2,
  vx: 0,
  rx: 0,
  ry: 0,
  rz: 0,
  vrx: 1,
  vry: 0,
  vrz: 0,
  sway: 0,
  swayAmp: 1,
  colorIndex: 0,
  ...over,
})

describe('叶子数量与能力判定', () => {
  it('桌面端比移动端多', () => {
    expect(leafCountFor(false)).toBe(LEAF_COUNT_DESKTOP)
    expect(leafCountFor(true)).toBe(LEAF_COUNT_COMPACT)
    expect(LEAF_COUNT_DESKTOP).toBeGreaterThan(LEAF_COUNT_COMPACT)
  })

  it('只有 WebGL 可用、未减少动效、非移动端才用 3D', () => {
    expect(canUseLeaves3D({ webgl: true, reduceMotion: false, compact: false })).toBe(true)
    expect(canUseLeaves3D({ webgl: false, reduceMotion: false, compact: false })).toBe(false)
    expect(canUseLeaves3D({ webgl: true, reduceMotion: true, compact: false })).toBe(false)
    expect(canUseLeaves3D({ webgl: true, reduceMotion: false, compact: true })).toBe(false)
  })
})

describe('景深分档', () => {
  it('按深度分成远 / 中 / 近三档', () => {
    expect(bandOf(0)).toBe('far')
    expect(bandOf(0.39)).toBe('far')
    expect(bandOf(0.4)).toBe('mid')
    expect(bandOf(0.74)).toBe('mid')
    expect(bandOf(0.75)).toBe('near')
    expect(bandOf(1)).toBe('near')
  })
})

describe('生成叶子', () => {
  it('数量正确，字段都落在合法范围', () => {
    const leaves = createLeafSeeds(40, seeded(7))
    expect(leaves).toHaveLength(40)
    for (const item of leaves) {
      expect(item.x).toBeGreaterThanOrEqual(-1)
      expect(item.x).toBeLessThanOrEqual(1)
      expect(item.y).toBeGreaterThanOrEqual(-1)
      expect(item.y).toBeLessThanOrEqual(1)
      expect(item.z).toBeGreaterThanOrEqual(0)
      expect(item.z).toBeLessThanOrEqual(1)
      expect(item.size).toBeGreaterThan(0)
      expect(item.vy).toBeGreaterThan(0)
      expect(item.colorIndex).toBeGreaterThanOrEqual(0)
      expect(item.colorIndex).toBeLessThan(LEAF_COLORS.length)
    }
  })

  it('同一个种子得到同一批叶子', () => {
    expect(createLeafSeeds(12, seeded(3))).toEqual(createLeafSeeds(12, seeded(3)))
  })

  it('近处的叶子更大', () => {
    const leaves = createLeafSeeds(200, seeded(11))
    const far = leaves.filter((l) => l.z < 0.3)
    const near = leaves.filter((l) => l.z > 0.7)
    const avg = (list: LeafSeed[]) => list.reduce((sum, l) => sum + l.size, 0) / list.length
    expect(avg(near)).toBeGreaterThan(avg(far))
  })
})

describe('运动步进', () => {
  it('叶子往下落、随摆动横移、同时翻转', () => {
    const item = leaf({ vy: 0.2, swayAmp: 1 })
    stepLeaf(item, 0.5)
    expect(item.y).toBeLessThan(0)
    expect(item.x).not.toBe(0)
    expect(item.rx).toBeGreaterThan(0)
    expect(item.sway).toBeGreaterThan(0)
  })

  it('单帧步长有上限：切回标签页不会瞬移', () => {
    const a = leaf({ vy: 0.2 })
    const b = leaf({ vy: 0.2 })
    stepLeaf(a, 5)
    stepLeaf(b, MAX_STEP)
    expect(a.y).toBeCloseTo(b.y, 10)
  })

  it('负的时间步不会让叶子倒退', () => {
    const item = leaf({ y: 0.3 })
    stepLeaf(item, -1)
    expect(item.y).toBe(0.3)
  })

  it('飘出画面底部后回到顶部', () => {
    const item = leaf({ y: -1.17, vy: 0.5 })
    stepLeaf(item, 0.05)
    expect(item.y).toBeGreaterThan(1)
  })

  it('飘出左右边界后从另一侧回来', () => {
    const right = leaf({ x: 1.19, y: 0, vx: 0.4, swayAmp: 0 })
    stepLeaf(right, 0.05)
    expect(right.x).toBeLessThan(-1)

    const left = leaf({ x: -1.19, y: 0, vx: -0.4, swayAmp: 0 })
    stepLeaf(left, 0.05)
    expect(left.x).toBeGreaterThan(1)
  })
})