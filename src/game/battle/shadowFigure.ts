/**
 * 黑影剪影：程序化绘制（不新增登记资产，也不透露伏击者身份）。
 * 2D 舞台直接渲染成 SVG，3D 舞台用同一组路径画到 Canvas 再做贴图。
 * 坐标系 200×400，人物面朝左（对手站在画面右侧）。
 */
export const SHADOW_VIEWBOX = { width: 200, height: 400 } as const

export const SHADOW_PATHS = {
  /** 肩颈与长袍（含两只垂袖） */
  body: 'M88 84 L112 84 C130 88 146 96 152 112 C166 140 172 190 166 250 C158 246 146 240 134 236 C142 290 152 340 160 386 C140 380 122 392 100 386 C78 392 60 380 40 386 C48 340 58 290 66 236 C54 240 42 246 34 250 C28 190 34 140 48 112 C54 96 70 88 88 84 Z',
  head: 'M80 62a20 24 0 1 1 40 0a20 24 0 1 1-40 0z',
  /** 发髻 */
  knot: 'M95 30a8 11 0 1 1 16 0a8 11 0 1 1-16 0z',
  /** 飘起的发带 */
  ribbon: 'M110 44 C130 38 150 46 164 60 C148 54 130 52 112 56 Z',
  /** 垂手握着的长刀 */
  blade: 'M46 230 L52 238 L12 340 L4 334 Z',
  guard: 'M40 222 L60 236 L56 242 L36 228 Z',
} as const

export const SHADOW_FILL = ['#0b0e1b', '#1a2036'] as const
export const SHADOW_RIM = 'rgba(127, 184, 168, 0.38)'

/** 把剪影画进 2D 画布（宽高比保持 1:2） */
export function drawShadowFigure(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const scale = Math.min(width / SHADOW_VIEWBOX.width, height / SHADOW_VIEWBOX.height)
  ctx.save()
  ctx.scale(scale, scale)
  const fill = ctx.createLinearGradient(0, 20, 0, 390)
  fill.addColorStop(0, SHADOW_FILL[0])
  fill.addColorStop(1, SHADOW_FILL[1])
  ctx.fillStyle = fill
  ctx.strokeStyle = SHADOW_RIM
  ctx.lineWidth = 1.6
  ctx.lineJoin = 'round'
  for (const d of Object.values(SHADOW_PATHS)) {
    const path = new Path2D(d)
    ctx.fill(path)
    ctx.stroke(path)
  }
  ctx.restore()
}
