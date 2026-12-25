/**
 * 封面 3D 枫叶：three.js 实例化网格。
 *
 * - 叶片是带透明通道的贴图平面，按深度分三档（远/中/近），各档透明度与明度不同，
 *   配合透视与光照做出景深与翻转的受光变化；
 * - 相机跟随指针轻微偏移，产生视差；
 * - 标签页隐藏时暂停渲染；卸载时释放 GPU 资源；
 * - 不拦截任何指针事件，文字与按钮照常可点。
 *
 * 本组件由 CoverLeaves 动态 import 懒加载，只有封面会下载 three。
 */
import { useEffect, useRef } from 'react'
import {
  AmbientLight,
  CanvasTexture,
  Color,
  DirectionalLight,
  DoubleSide,
  InstancedMesh,
  MeshLambertMaterial,
  Object3D,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  WebGLRenderer,
} from 'three'
import { bandOf, createLeafSeeds, leafCountFor, stepLeaf } from '../lib/leaves3d'
import type { LeafBand, LeafSeed } from '../lib/leaves3d'
import { LEAF_COLORS, LEAF_PATH } from '../lib/mapleLeaf'

interface MapleLeaves3DProps {
  compact: boolean
  /** 首帧渲染完成后通知外壳，可以把 2D 兜底淡出 */
  onReady?: () => void
  /** WebGL 初始化失败时通知外壳退回 2D */
  onError?: () => void
}

const FOV = 45
const CAMERA_Z = 14
const TAN_HALF = Math.tan((FOV * Math.PI) / 360)
/** 叶子在相机前后的分布范围：z 越大越近 */
const DEPTH_NEAR = 6
const DEPTH_FAR = -9

const BAND_STYLE: Record<LeafBand, { opacity: number; shade: number }> = {
  far: { opacity: 0.5, shade: 0.5 },
  mid: { opacity: 0.78, shade: 0.78 },
  near: { opacity: 0.96, shade: 1 },
}

function leafTexture(): CanvasTexture | null {
  const size = 128
  const surface = document.createElement('canvas')
  surface.width = size
  surface.height = size
  const ctx = surface.getContext('2d')
  if (!ctx) return null
  ctx.translate(size / 2, size / 2)
  ctx.scale(size / 24, size / 24)
  ctx.translate(-12, -12)
  ctx.fillStyle = '#ffffff'
  ctx.fill(new Path2D(LEAF_PATH))
  return new CanvasTexture(surface)
}

export default function MapleLeaves3D({ compact, onReady, onError }: MapleLeaves3DProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  const readyRef = useRef(onReady)
  const errorRef = useRef(onError)
  readyRef.current = onReady
  errorRef.current = onError

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return

    let renderer: WebGLRenderer
    try {
      renderer = new WebGLRenderer({
        canvas,
        alpha: true,
        antialias: !compact,
        powerPreference: 'low-power',
      })
    } catch {
      errorRef.current?.()
      return
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
    renderer.setClearColor(0x000000, 0)

    const scene = new Scene()
    const camera = new PerspectiveCamera(FOV, 1, 0.1, 80)
    camera.position.set(0, 0, CAMERA_Z)

    scene.add(new AmbientLight(0xffffff, 0.78))
    const sun = new DirectionalLight(0xfff0d8, 1.5)
    sun.position.set(-6, 9, 12)
    scene.add(sun)

    const texture = leafTexture()
    if (!texture) {
      renderer.dispose()
      errorRef.current?.()
      return
    }

    const geometry = new PlaneGeometry(1, 1)
    const leaves = createLeafSeeds(leafCountFor(compact))
    const buckets: Record<LeafBand, LeafSeed[]> = { far: [], mid: [], near: [] }
    for (const leaf of leaves) buckets[bandOf(leaf.z)].push(leaf)

    const meshes = {} as Record<LeafBand, InstancedMesh>
    const materials: MeshLambertMaterial[] = []
    const tint = new Color()
    for (const band of ['far', 'mid', 'near'] as LeafBand[]) {
      const style = BAND_STYLE[band]
      const material = new MeshLambertMaterial({
        map: texture,
        alphaTest: 0.35,
        transparent: true,
        opacity: style.opacity,
        depthWrite: false,
        side: DoubleSide,
      })
      materials.push(material)
      const mesh = new InstancedMesh(geometry, material, Math.max(buckets[band].length, 1))
      mesh.count = buckets[band].length
      mesh.frustumCulled = false
      buckets[band].forEach((leaf, i) => {
        tint.set(LEAF_COLORS[leaf.colorIndex] ?? LEAF_COLORS[0]).multiplyScalar(style.shade)
        mesh.setColorAt(i, tint)
      })
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
      scene.add(mesh)
      meshes[band] = mesh
    }

    const dummy = new Object3D()
    let width = 1
    let height = 1
    let aspect = 1
    let targetX = 0
    let targetY = 0
    let last = performance.now()
    let raf = 0
    let ready = false

    const resize = () => {
      width = Math.max(canvas.clientWidth, 1)
      height = Math.max(canvas.clientHeight, 1)
      aspect = width / height
      renderer.setSize(width, height, false)
      camera.aspect = aspect
      camera.updateProjectionMatrix()
    }

    const place = (leaf: LeafSeed, index: number, mesh: InstancedMesh) => {
      // 按各自的深度换算世界坐标：屏幕上分布均匀，透视只影响大小
      const worldZ = DEPTH_FAR + (DEPTH_NEAR - DEPTH_FAR) * leaf.z
      const distance = CAMERA_Z - worldZ
      const halfH = distance * TAN_HALF
      dummy.position.set(leaf.x * halfH * aspect * 1.1, leaf.y * halfH * 1.1, worldZ)
      dummy.rotation.set(leaf.rx, leaf.ry, leaf.rz)
      dummy.scale.setScalar(leaf.size)
      dummy.updateMatrix()
      mesh.setMatrixAt(index, dummy.matrix)
    }

    const frame = (now: number) => {
      const dt = (now - last) / 1000
      last = now

      for (const band of ['far', 'mid', 'near'] as LeafBand[]) {
        const list = buckets[band]
        const mesh = meshes[band]
        for (let i = 0; i < list.length; i += 1) {
          place(stepLeaf(list[i], dt), i, mesh)
        }
        mesh.instanceMatrix.needsUpdate = true
      }

      camera.position.x += (targetX - camera.position.x) * 0.06
      camera.position.y += (targetY - camera.position.y) * 0.06
      renderer.render(scene, camera)

      if (!ready) {
        ready = true
        canvas.classList.add('is-ready')
        readyRef.current?.()
      }
      raf = window.requestAnimationFrame(frame)
    }

    const onPointer = (e: PointerEvent) => {
      targetX = (e.clientX / Math.max(window.innerWidth, 1) - 0.5) * 1.8
      targetY = -(e.clientY / Math.max(window.innerHeight, 1) - 0.5) * 1.1
    }

    const onVisibility = () => {
      if (document.hidden) {
        if (raf) window.cancelAnimationFrame(raf)
        raf = 0
      } else if (!raf) {
        last = performance.now()
        raf = window.requestAnimationFrame(frame)
      }
    }

    resize()
    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', onPointer, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    raf = window.requestAnimationFrame(frame)

    return () => {
      if (raf) window.cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onPointer)
      document.removeEventListener('visibilitychange', onVisibility)
      geometry.dispose()
      for (const material of materials) material.dispose()
      texture.dispose()
      renderer.dispose()
    }
  }, [compact])

  return <canvas className="leaves leaves--3d" ref={ref} aria-hidden="true" />
}
