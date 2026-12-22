import { useEffect, useRef } from 'react'

const LEAF_PATH =
  'M12 1.5c.6 2.2 1.5 4 2.6 5.4l2.9-1.6c-.2 2 .1 3.6.9 5l3.6-.4c-1.2 1.9-2 3.4-2.2 5l2.6 1.9c-2.2.4-3.9 1.2-5.2 2.4l.9 3.4c-2-1.2-3.8-1.6-5.5-1.3L12 24l-1.6-3.1c-1.7-.3-3.5.1-5.5 1.3l.9-3.4c-1.3-1.2-3-2-5.2-2.4l2.6-1.9c-.2-1.6-1-3.1-2.2-5l3.6.4c.8-1.4 1.1-3 .9-5l2.9 1.6C10.5 5.5 11.4 3.7 12 1.5z'

const COLORS = ['#c2362b', '#b93226', '#d4553a', '#a82a20', '#e08a4a', '#d9a441']

interface Leaf {
  x: number
  y: number
  size: number
  vy: number
  vx: number
  rot: number
  vr: number
  sway: number
  swayAmp: number
  color: string
  alpha: number
}

export default function MapleLeaves({ count = 28 }: { count?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    let w = 0
    let h = 0
    let raf = 0

    const resize = () => {
      w = canvas.clientWidth
      h = canvas.clientHeight
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    const path = new Path2D(LEAF_PATH)

    const spawn = (initial: boolean): Leaf => ({
      x: Math.random() * w,
      y: initial ? Math.random() * h : -40,
      size: 14 + Math.random() * 20,
      vy: 0.25 + Math.random() * 0.55,
      vx: (Math.random() - 0.5) * 0.4,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.012,
      sway: Math.random() * Math.PI * 2,
      swayAmp: 0.4 + Math.random() * 0.9,
      color: COLORS[Math.floor(Math.random() * COLORS.length)],
      alpha: 0.55 + Math.random() * 0.4,
    })

    const leaves: Leaf[] = Array.from({ length: count }, () => spawn(true))

    const draw = () => {
      ctx.clearRect(0, 0, w, h)
      for (const l of leaves) {
        ctx.save()
        ctx.translate(l.x, l.y)
        ctx.rotate(l.rot)
        ctx.scale(l.size / 24, l.size / 24)
        ctx.globalAlpha = l.alpha
        ctx.fillStyle = l.color
        ctx.translate(-12, -12)
        ctx.fill(path)
        ctx.restore()
      }
    }

    if (reduceMotion) {
      draw()
      // 改 canvas.width 会清空画布，尺寸变化后必须重绘，否则枫叶永久消失
      const onResize = () => {
        resize()
        draw()
      }
      window.removeEventListener('resize', resize)
      window.addEventListener('resize', onResize)
      return () => window.removeEventListener('resize', onResize)
    }

    let last = performance.now()
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 16.67, 3)
      last = now
      for (let i = 0; i < leaves.length; i++) {
        const l = leaves[i]
        l.y += l.vy * dt
        l.sway += 0.012 * dt
        l.x += (l.vx + Math.sin(l.sway) * l.swayAmp * 0.6) * dt
        l.rot += l.vr * dt
        if (l.y > h + 40 || l.x < -60 || l.x > w + 60) leaves[i] = spawn(false)
      }
      draw()
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)

    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
    }
  }, [count])

  return <canvas className="leaves" ref={ref} aria-hidden="true" />
}
