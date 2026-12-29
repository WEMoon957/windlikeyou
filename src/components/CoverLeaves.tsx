/**
 * 封面枫叶的外壳：按能力决定用 3D 还是 Canvas 2D。
 *
 * - 先渲染 Canvas 2D（首屏立刻有叶子），three 的代码块在后台下载；
 * - 条件满足（WebGL 可用 + 未要求减少动效 + 非移动端）才加载 3D；
 * - 3D 首帧出来后再把 2D 淡出，避免闪一下空屏；
 * - 3D 初始化失败或环境变化时退回 2D。
 */
import { useCallback, useEffect, useState } from 'react'
import type { ComponentType } from 'react'
import MapleLeaves from './MapleLeaves'
import { canUseLeaves3D } from '../lib/leaves3d'
import { useIsCompactViewport } from '../lib/viewport'

interface Leaves3DProps {
  compact: boolean
  onReady?: () => void
  onError?: () => void
}

type Phase = '2d' | 'swap' | '3d'

const hasWebGL = (): boolean => {
  try {
    const probe = document.createElement('canvas')
    const gl = probe.getContext('webgl2') ?? probe.getContext('webgl')
    if (!gl) return false
    gl.getExtension('WEBGL_lose_context')?.loseContext()
    return true
  } catch {
    return false
  }
}

const prefersReducedMotion = (): boolean =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches

export default function CoverLeaves() {
  const compact = useIsCompactViewport()
  const [Leaves3D, setLeaves3D] = useState<ComponentType<Leaves3DProps> | null>(null)
  const [phase, setPhase] = useState<Phase>('2d')

  useEffect(() => {
    if (!canUseLeaves3D({ webgl: hasWebGL(), reduceMotion: prefersReducedMotion(), compact })) return
    let cancelled = false
    import('./MapleLeaves3D')
      .then((mod) => {
        if (!cancelled) setLeaves3D(() => mod.default)
      })
      .catch(() => {
        /* 代码块下载失败：保持 2D */
      })
    return () => {
      cancelled = true
    }
  }, [compact])

  useEffect(() => {
    if (phase !== 'swap') return
    const id = window.setTimeout(() => setPhase('3d'), 640)
    return () => window.clearTimeout(id)
  }, [phase])

  const onReady = useCallback(() => setPhase('swap'), [])
  const onError = useCallback(() => {
    setLeaves3D(null)
    setPhase('2d')
  }, [])

  return (
    <>
      {phase !== '3d' && <MapleLeaves count={compact ? 12 : 28} compact={compact} leaving={phase === 'swap'} />}
      {Leaves3D ? <Leaves3D compact={compact} onReady={onReady} onError={onError} /> : null}
    </>
  )
}
