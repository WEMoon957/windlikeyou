/**
 * 运行环境能力探测：WebGL 是否可用、是否要求减少动效。
 * 封面枫叶与对决舞台共用同一份判断，避免两处各写一遍。
 */

export const hasWebGL = (): boolean => {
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

export const prefersReducedMotion = (): boolean =>
  typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
