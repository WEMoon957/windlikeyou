import { useEffect, useRef } from 'react'
import {
  AdditiveBlending,
  CanvasTexture,
  Color,
  DoubleSide,
  Fog,
  Group,
  InstancedMesh,
  LinearFilter,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  RingGeometry,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three'
import type { Texture } from 'three'
import { createLeafSeeds, leafCountFor, stepLeaf } from '../../lib/leaves3d'
import { LEAF_COLORS, LEAF_PATH } from '../../lib/mapleLeaf'
import { resolveAssetUrl } from '../assets/registry'
import { drawShadowFigure } from './shadowFigure'
import { beatKind, HIT_STOP, moveMotion, PACE, planFx } from './stage'
import type { BattleBeat, BattleStageProps, FxEvent } from './stage'
import type { MoveId } from './types'

/**
 * 3D 舞台：背景贴图在远平面，双方是 3D 空间里的面片（立绘或程序化黑影），
 * 配枫叶粒子、镜头推拉与震动，以及按招式区分的刀光、气罩、冲击波与火花。
 * 演出完全由 beat 驱动（特效计划见 stage.planFx），不持有规则状态。
 *
 * 移动端注意事项（沿用封面枫叶的做法并补齐）：
 * - 像素比上限 1.5、low-power；标签页隐藏时暂停；卸载时释放 GPU 资源；
 * - 大贴图先缩到 1280 / 1024 以内再上传，避免低端机显存与上下文丢失；
 * - WebGL 初始化失败或上下文丢失时通知外壳退回 2D 舞台，战斗不会卡住。
 */

const FOV = 40
const CAM_Y = 1.5
const CAM_Z = 7
const BG_Z = -9
const PLAYER_Z = 1.6
const ENEMY_Z = -1.2
const TAN_HALF = Math.tan((FOV * Math.PI) / 360)
const IMPACT = PACE.full.impact
const DONE = PACE.full.done
const WINDUP = IMPACT * 0.45
const SPARKS = 28
const SLASHES = 3
const SPRITE_ASPECT = 900 / 1400
const SHADOW_ASPECT = 0.5
const NIGHT = new Color(0.8, 0.85, 1)
const HIT = new Color(1.9, 1.5, 1.45)
const GLOW = new Color(1.7, 1.55, 1.2)
const GOLD = new Color(0xffe2a8)
const CRIMSON = new Color(0xff7a66)
const LAMP = new Color(0xa8d5cf)
const BROKEN = new Color(0xff5a4a)
const WHITE = new Color(0xfff3d0)

const halfHeight = (z: number): number => TAN_HALF * (CAM_Z - z)
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))
const easeOut = (v: number): number => 1 - (1 - v) ** 3
const easeInOut = (v: number): number => v * v * (3 - 2 * v)
const lerp = (a: number, b: number, u: number): number => a + (b - a) * u

/** 出招位移：先微微后撤蓄势，前冲到命中，停一下再收回 */
function lunge(t: number): number {
  if (t < 0) return 0
  if (t < WINDUP) return -0.2 * easeOut(t / WINDUP)
  if (t < IMPACT) return -0.2 + 1.2 * easeOut((t - WINDUP) / (IMPACT - WINDUP))
  if (t < IMPACT + 150) return 1
  return 1 - easeInOut(clamp01((t - IMPACT - 150) / (DONE - IMPACT - 150)))
}

/** 受击位移：命中瞬间被震开，随后回位 */
function recoil(t: number): number {
  if (t < IMPACT) return 0
  const u = clamp01((t - IMPACT) / (DONE - IMPACT))
  return Math.sin(Math.min(1, u * 2.4) * Math.PI) * (1 - u) * 1.5
}

interface Pose {
  /** 朝对手方向的位移 */
  dx: number
  dy: number
  dz: number
  lean: number
  glow: number
  hit: number
}

const NO_POSE: Pose = { dx: 0, dy: 0, dz: 0, lean: 0, glow: 0, hit: 0 }

/** 出手方：蓄势后撤并上提，前冲时前倾；绝技蓄势时发亮 */
function attackerPose(move: MoveId, t: number): Pose {
  const m = moveMotion(move)
  const l = lunge(t)
  const rise =
    t < WINDUP ? m.rise * easeOut(t / WINDUP) : t < IMPACT ? m.rise * (1 - easeInOut((t - WINDUP) / (IMPACT - WINDUP))) : 0
  return {
    dx: l * m.lunge,
    dy: rise,
    dz: l * m.lunge * 0.9,
    lean: l < 0 ? l * 0.25 : l * m.lean,
    glow: move === 'ultimate' && t < IMPACT ? clamp01(t / WINDUP) : 0,
    hit: 0,
  }
}

function targetPose(t: number): Pose {
  const r = recoil(t)
  return { dx: -r * 0.5, dy: 0, dz: -r * 0.25, lean: -r * 0.12, glow: 0, hit: r }
}

/** 守对守：双方各上前半步 */
function guardPose(t: number): Pose {
  const u = Math.sin(clamp01(t / DONE) * Math.PI)
  return { dx: 0.22 * u, dy: 0, dz: 0.15 * u, lean: -0.04 * u, glow: 0, hit: 0 }
}

const mix = (a: Pose, b: Pose, ka: number, kb: number): Pose => ({
  dx: a.dx * ka + b.dx * kb,
  dy: a.dy * ka + b.dy * kb,
  dz: a.dz * ka + b.dz * kb,
  lean: a.lean * ka + b.lean * kb,
  glow: a.glow * ka + b.glow * kb,
  hit: a.hit * ka + b.hit * kb,
})

function canvasTexture(canvas: HTMLCanvasElement): CanvasTexture {
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  texture.generateMipmaps = false
  texture.minFilter = LinearFilter
  texture.magFilter = LinearFilter
  return texture
}

/** 载入图片并按最长边降采样，再做成贴图（失败返回 null，由调用方降级） */
async function loadTexture(url: string, maxSide: number): Promise<Texture | null> {
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.decoding = 'async'
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('image load failed'))
      el.src = url
    })
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
    const width = Math.max(1, Math.round(img.naturalWidth * scale))
    const height = Math.max(1, Math.round(img.naturalHeight * scale))
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) return null
    ctx.drawImage(img, 0, 0, width, height)
    return canvasTexture(canvas)
  } catch {
    return null
  }
}

function shadowTexture(): Texture | null {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 1024
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  drawShadowFigure(ctx, 512, 1024)
  return canvasTexture(canvas)
}

function leafTexture(): Texture | null {
  const size = 128
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.translate(size / 2, size / 2)
  ctx.scale(size / 24, size / 24)
  ctx.translate(-12, -12)
  ctx.fillStyle = '#ffffff'
  ctx.fill(new Path2D(LEAF_PATH))
  return canvasTexture(canvas)
}

/** 一弯刀光：两端渐隐的月牙，中段最亮 */
function slashTexture(): Texture | null {
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 96
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const gradient = ctx.createLinearGradient(0, 0, 256, 0)
  gradient.addColorStop(0, 'rgba(255,255,255,0)')
  gradient.addColorStop(0.18, 'rgba(255,255,255,0.9)')
  gradient.addColorStop(0.5, 'rgba(255,255,255,1)')
  gradient.addColorStop(0.82, 'rgba(255,255,255,0.9)')
  gradient.addColorStop(1, 'rgba(255,255,255,0)')
  const crescent = (): void => {
    ctx.beginPath()
    ctx.moveTo(6, 70)
    ctx.quadraticCurveTo(128, -46, 250, 46)
    ctx.quadraticCurveTo(128, 30, 6, 70)
    ctx.closePath()
    ctx.fill()
  }
  // 先铺一层柔光，再画实心的月牙
  ctx.filter = 'blur(7px)'
  ctx.globalAlpha = 0.7
  ctx.fillStyle = gradient
  crescent()
  ctx.filter = 'none'
  ctx.globalAlpha = 1
  crescent()
  return canvasTexture(canvas)
}

/** 护身气罩：同心圆环 + 一片枫叶 */
function wardTexture(): Texture | null {
  const size = 256
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.strokeStyle = 'rgba(255,255,255,0.95)'
  ctx.lineWidth = 7
  ctx.beginPath()
  ctx.arc(128, 128, 112, 0, Math.PI * 2)
  ctx.stroke()
  ctx.lineWidth = 2
  for (const r of [96, 70]) {
    ctx.beginPath()
    ctx.arc(128, 128, r, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.save()
  ctx.translate(128, 128)
  ctx.scale(4.2, 4.2)
  ctx.translate(-12, -12)
  ctx.fillStyle = 'rgba(255,255,255,0.55)'
  ctx.fill(new Path2D(LEAF_PATH))
  ctx.restore()
  return canvasTexture(canvas)
}

/** 贴图加载失败时的夜空兜底 */
function nightTexture(): Texture | null {
  const canvas = document.createElement('canvas')
  canvas.width = 64
  canvas.height = 256
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  const gradient = ctx.createLinearGradient(0, 0, 0, 256)
  gradient.addColorStop(0, '#141a2e')
  gradient.addColorStop(0.6, '#1d2740')
  gradient.addColorStop(1, '#0b0d14')
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, 64, 256)
  return canvasTexture(canvas)
}

interface Ghost {
  group: Group
  mat: MeshBasicMaterial
}

interface Fighter {
  group: Group
  mesh: Mesh
  mat: MeshBasicMaterial
  ghosts: Ghost[]
  flip: boolean
  aspect: number
  /** 朝对手的方向：玩家 +1，对手 -1 */
  dir: 1 | -1
  height: number
  rest: { x: number; y: number; z: number }
  center: { x: number; y: number; z: number }
}

export default function BattleStage3D({ config, beat, onError }: BattleStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const onErrorRef = useRef(onError)
  onErrorRef.current = onError
  const beatRef = useRef<{ beat: BattleBeat; start: number } | null>(null)
  const beatId = beat?.id ?? null

  // 每次出招重新计时；beat 结束后由渲染循环清空
  useEffect(() => {
    beatRef.current = beat ? { beat, start: performance.now() } : null
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [beatId])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const compact = window.innerWidth < 768

    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({ canvas, antialias: !compact, alpha: false, powerPreference: 'low-power' })
    } catch {
      onErrorRef.current?.()
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.setClearColor(0x0b0d14, 1)

    let disposed = false
    const onContextLost = (event: Event) => {
      event.preventDefault()
      onErrorRef.current?.()
    }
    canvas.addEventListener('webglcontextlost', onContextLost)

    const scene = new Scene()
    scene.fog = new Fog(0x0b0d14, 9, 22)
    const camera = new PerspectiveCamera(FOV, 1, 0.1, 60)
    camera.position.set(0, CAM_Y, CAM_Z)
    scene.add(camera)

    const owned: { dispose(): void }[] = []
    const plane = (material: MeshBasicMaterial, order: number): { mesh: Mesh; mat: MeshBasicMaterial } => {
      const geometry = new PlaneGeometry(1, 1)
      owned.push(geometry, material)
      const mesh = new Mesh(geometry, material)
      mesh.renderOrder = order
      return { mesh, mat: material }
    }
    const additive = (color: number, map: Texture | null = null): MeshBasicMaterial =>
      new MeshBasicMaterial({
        color,
        map,
        transparent: true,
        opacity: 0,
        blending: AdditiveBlending,
        depthWrite: false,
        depthTest: false,
        side: DoubleSide,
        fog: false,
      })
    const spriteMaterial = (): MeshBasicMaterial =>
      new MeshBasicMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        side: DoubleSide,
        color: NIGHT.clone(),
        fog: false,
      })

    // ── 背景 ──
    const backgroundMat = new MeshBasicMaterial({ depthTest: false, depthWrite: false, fog: false })
    const { mesh: background } = plane(backgroundMat, -10)
    scene.add(background)

    // ── 角色面片 + 残影 ──
    const makeFighter = (flip: boolean, dir: 1 | -1, order: number): Fighter => {
      const mat = spriteMaterial()
      const { mesh } = plane(mat, order)
      const group = new Group()
      group.add(mesh)
      scene.add(group)
      const ghosts: Ghost[] = [0, 1].map((i) => {
        const ghostMat = spriteMaterial()
        const ghost = plane(ghostMat, order - 0.5 + i * 0.1)
        const ghostGroup = new Group()
        ghostGroup.add(ghost.mesh)
        scene.add(ghostGroup)
        return { group: ghostGroup, mat: ghostMat }
      })
      return {
        group,
        mesh,
        mat,
        ghosts,
        flip,
        aspect: SHADOW_ASPECT,
        dir,
        height: 1,
        rest: { x: 0, y: 0, z: 0 },
        center: { x: 0, y: 0, z: 0 },
      }
    }
    const me = makeFighter(!!config.player.flip, 1, 2)
    const foe = makeFighter(!!config.enemy.flip, -1, 0)

    // 合围的淡影：只在对手是匿名黑影（没有立绘）时出现
    const extras: { mesh: Mesh; mat: MeshBasicMaterial }[] = []
    if (!config.enemy.assetId) {
      for (const order of [-5, -4, -3]) {
        const extra = plane(spriteMaterial(), order)
        scene.add(extra.mesh)
        extras.push(extra)
      }
    }

    // ── 枫叶 ──
    const leafMap = leafTexture()
    const leafCount = leafCountFor(compact)
    const seeds = createLeafSeeds(leafCount)
    const leafMat = new MeshBasicMaterial({
      map: leafMap,
      transparent: true,
      alphaTest: 0.35,
      depthWrite: false,
      depthTest: false,
      side: DoubleSide,
      fog: false,
    })
    const leafGeo = new PlaneGeometry(1, 1)
    owned.push(leafGeo, leafMat)
    const leaves = new InstancedMesh(leafGeo, leafMat, leafCount)
    // 叶子画在对手之后、主角之前：永远不会挡住前景主角的脸
    leaves.renderOrder = 1
    leaves.frustumCulled = false
    const tint = new Color()
    for (let i = 0; i < leafCount; i += 1) {
      tint.set(LEAF_COLORS[seeds[i].colorIndex])
      // 远处的叶子压暗一些，叠出景深
      tint.multiplyScalar(0.45 + seeds[i].z * 0.55)
      leaves.setColorAt(i, tint)
    }
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true
    scene.add(leaves)

    // ── 特效 ──
    const slashMap = slashTexture()
    const slashes = Array.from({ length: SLASHES }, () => {
      const s = plane(additive(0xffffff, slashMap), 6)
      s.mesh.visible = false
      scene.add(s.mesh)
      return { mesh: s.mesh, mat: s.mat, start: -1e9, x: 0, y: 0, z: 0, rot: 0, w: 1, h: 1, dur: 340 }
    })
    let slashIndex = 0
    const ringMat = additive(0xa8d5cf)
    const ringMesh = new Mesh(new RingGeometry(0.86, 1, 48), ringMat)
    owned.push(ringMesh.geometry)
    ringMesh.renderOrder = 5
    ringMesh.visible = false
    scene.add(ringMesh)
    const ring = { start: -1e9, x: 0, y: 0, z: 0, sx: 1, sy: 1 }
    const ward = plane(additive(0xa8d5cf, wardTexture()), 5)
    ward.mesh.visible = false
    scene.add(ward.mesh)
    const wardState = { start: -1e9, x: 0, y: 0, z: 0 }
    const sparkMat = additive(0xffe2a8)
    const sparkGeo = new PlaneGeometry(1, 1)
    owned.push(sparkGeo, sparkMat)
    const sparks = new InstancedMesh(sparkGeo, sparkMat, SPARKS)
    sparks.renderOrder = 6
    sparks.frustumCulled = false
    sparks.visible = false
    scene.add(sparks)
    const sparkState = { start: -1e9, x: 0, y: 0, z: 0 }
    const flashMat = additive(0xfff3d0)
    const { mesh: flash } = plane(flashMat, 9)
    flash.position.z = -1
    camera.add(flash)
    const flashState = { start: -1e9, amount: 0 }

    const dummy = new Object3D()
    const sparkVel = Array.from({ length: SPARKS }, () => ({ x: 0, y: 0, z: 0, size: 1 }))

    // ── 布局：按 NDC 摆放，竖屏横屏都成立 ──
    let aspect = 1
    const layout = (): void => {
      const width = canvas.clientWidth || 1
      const height = canvas.clientHeight || 1
      aspect = width / height
      renderer.setSize(width, height, false)
      camera.aspect = aspect
      camera.updateProjectionMatrix()

      const image = backgroundMat.map?.image as { width?: number; height?: number } | undefined
      const imageAspect = image?.width && image?.height ? image.width / image.height : 16 / 9
      const bgH = halfHeight(BG_Z) * 2
      const bgW = bgH * aspect
      let planeW = bgW * 1.14
      let planeH = planeW / imageAspect
      if (planeH < bgH * 1.14) {
        planeH = bgH * 1.14
        planeW = planeH * imageAspect
      }
      const focus = config.backgroundFocus ?? { x: 0.5, y: 0.5 }
      background.scale.set(planeW, planeH, 1)
      background.position.set((0.5 - focus.x) * planeW, CAM_Y + (focus.y - 0.5) * planeH, BG_Z)

      const place = (f: Fighter, ndcX: number, z: number, heightRatio: number, widthRatio: number, bottomNdc: number): void => {
        const hh = halfHeight(z)
        const hw = hh * aspect
        const h = Math.min(heightRatio * 2 * hh, (widthRatio * 2 * hw) / f.aspect)
        const w = h * f.aspect
        f.height = h
        f.mesh.scale.set(f.flip ? -w : w, h, 1)
        f.mesh.position.set(0, h / 2, 0)
        f.rest = { x: ndcX * hw, y: CAM_Y + bottomNdc * hh, z }
        f.center = { x: f.rest.x, y: f.rest.y + h * 0.58, z }
        f.group.position.set(f.rest.x, f.rest.y, z)
        for (const ghost of f.ghosts) {
          ghost.group.position.set(f.rest.x, f.rest.y, z)
          const child = ghost.group.children[0]
          child.scale.set(f.flip ? -w : w, h, 1)
          child.position.set(0, h / 2, 0)
        }
      }
      // 玩家：前景半身，底边压在画面下沿之外
      place(me, -0.4, PLAYER_Z, 0.7, 0.62, -1.06)
      place(foe, 0.42, ENEMY_Z, 0.5, 0.34, -0.5)

      const spots: [number, number, number][] = [
        [0.02, -3.2, 0.36],
        [0.78, -4.4, 0.3],
        [-0.5, -5.4, 0.26],
      ]
      extras.forEach(({ mesh, mat }, i) => {
        const [ndcX, z, ratio] = spots[i]
        const hh = halfHeight(z)
        const h = ratio * 2 * hh
        mesh.scale.set(h * SHADOW_ASPECT, h, 1)
        mesh.position.set(ndcX * hh * aspect, CAM_Y - 0.4 * hh + h / 2, z)
        mat.opacity = 0.3 + 0.12 * (extras.length - i)
      })

      flash.scale.set(2 * TAN_HALF * aspect * 1.3, 2 * TAN_HALF * 1.3, 1)
    }

    // ── 贴图：并行加载，失败各有降级 ──
    const bgUrl = resolveAssetUrl(config.backgroundAssetId)
    const meUrl = resolveAssetUrl(config.player.assetId)
    const foeUrl = resolveAssetUrl(config.enemy.assetId)
    const shadow = shadowTexture()
    if (shadow) owned.push(shadow)
    void Promise.all([
      bgUrl ? loadTexture(bgUrl, 1280) : Promise.resolve(null),
      meUrl ? loadTexture(meUrl, 1024) : Promise.resolve(null),
      foeUrl ? loadTexture(foeUrl, 1024) : Promise.resolve(null),
    ]).then(([bgMap, meMap, foeMap]) => {
      if (disposed) {
        for (const texture of [bgMap, meMap, foeMap]) texture?.dispose()
        return
      }
      const fallback = nightTexture()
      if (fallback) owned.push(fallback)
      backgroundMat.map = bgMap ?? fallback
      backgroundMat.needsUpdate = true
      if (bgMap) owned.push(bgMap)

      const assign = (f: Fighter, map: Texture | null): void => {
        f.aspect = map ? SPRITE_ASPECT : SHADOW_ASPECT
        f.mat.map = map ?? shadow
        f.mat.needsUpdate = true
        for (const ghost of f.ghosts) {
          ghost.mat.map = map ?? shadow
          ghost.mat.needsUpdate = true
        }
        if (map) owned.push(map)
      }
      assign(me, meMap)
      assign(foe, foeMap)

      for (const { mat } of extras) {
        mat.map = shadow
        mat.needsUpdate = true
      }
      layout()
    })

    const observer = new ResizeObserver(() => {
      if (!disposed) layout()
    })
    observer.observe(canvas)
    layout()

    // ── 特效触发 ──
    const mid = { x: 0, y: 0, z: 0 }
    const refreshMid = (): void => {
      mid.x = (me.center.x + foe.center.x) / 2
      mid.y = (me.center.y + foe.center.y) / 2
      mid.z = (me.center.z + foe.center.z) / 2
    }

    const fire = (e: FxEvent, now: number): void => {
      const at = e.where === 'player' ? me.center : e.where === 'enemy' ? foe.center : mid
      const dir = e.by === 'enemy' ? -1 : 1
      const heavy = e.variant === 'heavy'
      const color = e.variant === 'parry' ? LAMP : e.variant === 'broken' ? BROKEN : e.by === 'enemy' ? CRIMSON : e.by === 'player' ? GOLD : WHITE
      switch (e.type) {
        case 'streak': {
          const s = slashes[slashIndex++ % SLASHES]
          Object.assign(s, { start: now, x: at.x - dir * 0.3, y: at.y + 0.1, z: at.z + 0.2, rot: -0.12 * dir, w: 3.8, h: 0.6, dur: 300 })
          s.mat.color.copy(color)
          break
        }
        case 'crescent': {
          const s = slashes[slashIndex++ % SLASHES]
          Object.assign(s, {
            start: now,
            x: at.x - dir * 0.2,
            y: at.y + (heavy ? 0.3 : 0.1),
            z: at.z + 0.2,
            rot: (heavy ? -1.3 : -0.75) * dir,
            w: heavy ? 3.7 : 3.1,
            h: heavy ? 2.1 : 1.5,
            dur: heavy ? 440 : 360,
          })
          s.mat.color.copy(color)
          break
        }
        case 'ward':
          Object.assign(wardState, { start: now, x: at.x + dir * 0.55, y: at.y, z: at.z + 0.15 })
          ward.mat.color.copy(LAMP)
          break
        case 'shock':
          Object.assign(ring, { start: now, x: at.x, y: at.y - 0.5, z: at.z + 0.1, sx: heavy ? 3.3 : 2.3, sy: heavy ? 0.9 : 0.6 })
          ringMat.color.copy(color)
          break
        case 'burst':
          Object.assign(sparkState, { start: now, x: at.x, y: at.y, z: at.z + 0.25 })
          sparkMat.color.copy(color)
          for (const v of sparkVel) {
            const angle = Math.random() * Math.PI * 2
            const speed = (heavy ? 2.2 : 1.4) + Math.random() * 2.6
            v.x = Math.cos(angle) * speed
            v.y = Math.sin(angle) * speed + 0.8
            v.z = (Math.random() - 0.5) * 0.6
            v.size = 0.05 + Math.random() * (heavy ? 0.13 : 0.09)
          }
          if (e.variant === 'parry' || e.variant === 'broken' || e.where === 'mid') {
            Object.assign(ring, { start: now, x: at.x, y: at.y, z: at.z + 0.15, sx: 1.9, sy: 1.9 })
            ringMat.color.copy(color)
          }
          break
        case 'flash':
          Object.assign(flashState, { start: now, amount: heavy ? 0.5 : 0.24 })
          break
      }
    }

    // ── 渲染循环 ──
    let raf = 0
    let last = performance.now()
    let lastBeatId: number | null = null
    let events: FxEvent[] = []
    let nextEvent = 0

    const tick = (now: number): void => {
      raf = window.requestAnimationFrame(tick)
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000))
      last = now
      const time = now / 1000

      const active = beatRef.current
      const raw = active ? now - active.start : -1
      if (active && raw >= DONE) beatRef.current = null
      const t = active ? raw : -1
      // 命中后短暂定格，让受击看得清
      const tp = t >= IMPACT && t < IMPACT + HIT_STOP ? IMPACT : t

      if (active && active.beat.id !== lastBeatId) {
        lastBeatId = active.beat.id
        events = planFx(active.beat)
        nextEvent = 0
        refreshMid()
      } else if (!active) {
        lastBeatId = null
        events = []
        nextEvent = 0
      }
      while (nextEvent < events.length && t >= events[nextEvent].at) {
        fire(events[nextEvent], now)
        nextEvent += 1
      }

      const current = active?.beat ?? null
      const kind = beatKind(current)
      let pPose = NO_POSE
      let ePose = NO_POSE
      if (current && kind === 'player-hit') {
        pPose = attackerPose(current.playerMove, tp)
        ePose = targetPose(tp)
      } else if (current && kind === 'enemy-hit') {
        ePose = attackerPose(current.enemyMove, tp)
        pPose = targetPose(tp)
      } else if (current && kind === 'clash') {
        pPose = mix(attackerPose(current.playerMove, tp), targetPose(tp), 0.7, 0.5)
        ePose = mix(attackerPose(current.enemyMove, tp), targetPose(tp), 0.7, 0.5)
      } else if (current && kind === 'standoff') {
        pPose = guardPose(tp)
        ePose = guardPose(tp)
      }

      const apply = (f: Fighter, pose: Pose, phase: number): void => {
        const x = f.rest.x + f.dir * pose.dx
        const y = f.rest.y + pose.dy + Math.sin(time * 1.25 + phase) * 0.025
        const z = f.rest.z - f.dir * pose.dz
        f.group.position.set(x, y, z)
        f.mesh.rotation.z = -f.dir * pose.lean
        f.mat.color.copy(NIGHT).lerp(HIT, clamp01(pose.hit)).lerp(GLOW, pose.glow * 0.6)
        // 残影：前冲时拖在身后
        const amount = clamp01((pose.dx - 0.15) / 0.6)
        f.ghosts.forEach((ghost, i) => {
          const k = i === 0 ? 0.4 : 0.75
          ghost.group.position.set(lerp(x, f.rest.x, k), lerp(y, f.rest.y, k), lerp(z, f.rest.z, k))
          const child = ghost.group.children[0]
          child.rotation.z = f.mesh.rotation.z
          ghost.mat.opacity = amount * (i === 0 ? 0.34 : 0.18)
        })
      }
      apply(me, pPose, 0)
      apply(foe, ePose, 1.7)
      extras.forEach(({ mesh }, i) => {
        mesh.position.y += Math.sin(time * 0.9 + i * 2.1) * 0.0006
      })

      // 刀光
      for (const s of slashes) {
        const u = (now - s.start) / s.dur
        if (u >= 0 && u < 1) {
          s.mesh.visible = true
          s.mesh.position.set(s.x, s.y, s.z)
          s.mesh.rotation.z = s.rot
          s.mesh.scale.set(lerp(0.5, s.w, easeOut(u)), s.h, 1)
          s.mat.opacity = (1 - u) ** 1.3
        } else {
          s.mesh.visible = false
        }
      }

      // 冲击波 / 气浪
      const ru = (now - ring.start) / 520
      if (ru >= 0 && ru < 1) {
        ringMesh.visible = true
        ringMesh.position.set(ring.x, ring.y, ring.z)
        const grow = lerp(0.3, 1, easeOut(ru))
        ringMesh.scale.set(ring.sx * grow, ring.sy * grow, 1)
        ringMat.opacity = 0.8 * (1 - ru)
      } else {
        ringMesh.visible = false
      }

      // 护身气罩：弹出、停留、淡出
      const wu = (now - wardState.start) / (IMPACT - 120 + 280)
      if (wu >= 0 && wu < 1) {
        ward.mesh.visible = true
        ward.mesh.position.set(wardState.x, wardState.y, wardState.z)
        ward.mesh.scale.setScalar(lerp(0.4, 1.5, easeOut(Math.min(1, wu * 4))))
        ward.mesh.rotation.z = (now - wardState.start) * 0.0012
        ward.mat.opacity = wu < 0.72 ? 0.75 : 0.75 * (1 - (wu - 0.72) / 0.28)
      } else {
        ward.mesh.visible = false
      }

      // 火花
      const pu = (now - sparkState.start) / 520
      if (pu >= 0 && pu < 1) {
        sparks.visible = true
        const life = pu * 0.52
        for (let i = 0; i < SPARKS; i += 1) {
          const v = sparkVel[i]
          dummy.position.set(sparkState.x + v.x * life, sparkState.y + v.y * life - 2.4 * life * life, sparkState.z + v.z * life)
          dummy.rotation.set(0, 0, life * 6 + i)
          dummy.scale.setScalar(v.size * (1 - pu))
          dummy.updateMatrix()
          sparks.setMatrixAt(i, dummy.matrix)
        }
        sparks.instanceMatrix.needsUpdate = true
        sparkMat.opacity = 1 - pu
      } else {
        sparks.visible = false
      }

      // 闪光
      const fu = (now - flashState.start) / 260
      flashMat.opacity = fu >= 0 && fu < 1 ? flashState.amount * (1 - fu) : 0

      // 枫叶
      for (let i = 0; i < leafCount; i += 1) {
        const seed = stepLeaf(seeds[i], dt)
        const z = lerp(-4.5, 1.2, seed.z)
        const hh = halfHeight(z)
        dummy.position.set(seed.x * hh * aspect, CAM_Y + seed.y * hh, z)
        dummy.rotation.set(seed.rx, seed.ry, seed.rz)
        dummy.scale.setScalar(seed.size * 0.4)
        dummy.updateMatrix()
        leaves.setMatrixAt(i, dummy.matrix)
      }
      leaves.instanceMatrix.needsUpdate = true

      // 镜头：轻微摇摆 + 出招推近 + 命中震动（幅度随招式）
      const shakeAmp = current ? Math.max(moveMotion(current.playerMove).shake, moveMotion(current.enemyMove).shake) : 0
      const shake = t >= IMPACT && t < IMPACT + 420 ? (1 - (t - IMPACT) / 420) * shakeAmp : 0
      const reach = current ? Math.max(moveMotion(current.playerMove).lunge, moveMotion(current.enemyMove).lunge) : 0
      const dolly = kind === 'idle' ? 0 : lunge(Math.max(0, Math.min(t, IMPACT))) * 0.3 * reach
      const swayX = Math.sin(time * 0.45) * 0.05
      const swayY = Math.sin(time * 0.33) * 0.03
      const sx = shake * Math.sin(time * 61)
      const sy = shake * Math.cos(time * 53)
      camera.position.set(swayX + sx, CAM_Y + swayY + sy, CAM_Z - Math.max(0, dolly))
      camera.lookAt(swayX * 0.4 + sx * 0.5, CAM_Y + sy * 0.5, 0)

      renderer.render(scene, camera)
    }
    raf = window.requestAnimationFrame(tick)

    // 标签页隐藏时暂停渲染
    const onVisibility = (): void => {
      if (document.hidden) {
        window.cancelAnimationFrame(raf)
      } else {
        last = performance.now()
        raf = window.requestAnimationFrame(tick)
      }
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      disposed = true
      window.cancelAnimationFrame(raf)
      observer.disconnect()
      document.removeEventListener('visibilitychange', onVisibility)
      canvas.removeEventListener('webglcontextlost', onContextLost)
      for (const item of owned) item.dispose()
      leaves.dispose()
      sparks.dispose()
      renderer.dispose()
    }
  }, [config])

  return (
    <div className="bt-stage bt-stage-3d" aria-hidden="true">
      <canvas ref={canvasRef} />
      <div className="bt-vignette" />
    </div>
  )
}
