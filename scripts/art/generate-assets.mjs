#!/usr/bin/env node
/**
 * 《枫国纪事》剧情图片资产生成器 —— 原创 SVG 矢量美术（国风扁平：剪纸 + 水墨层次）。
 * 零依赖，Node ESM。运行：node scripts/art/generate-assets.mjs
 * 产物：public/game-assets/** 与 src/game/assets/manifest.json
 */
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const OUT_DIR = join(ROOT, 'public', 'game-assets')
const MANIFEST_PATH = join(ROOT, 'src', 'game', 'assets', 'manifest.json')
const STORY_ID = 'fengguo-jishi'

/* ------------------------------------------------------------------ 基础 */
const C = {
  maple: '#b93226',
  gold: '#b08d57',
  black: '#17171b',
  white: '#eef2ee',
  paper: '#f3ead8',
  night: '#141a2e',
  lamp: '#7fb8a8',
  line: '#2a1f1c',
}
const LS = { stroke: C.line, 'stroke-width': 2.5, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }
const LEAF_D =
  'M0,-1 L0.18,-0.45 L0.62,-0.72 L0.48,-0.25 L1,-0.05 L0.55,0.2 L0.7,0.62 L0.25,0.42 L0.12,0.95 L0,0.6 L-0.12,0.95 L-0.25,0.42 L-0.7,0.62 L-0.55,0.2 L-1,-0.05 L-0.48,-0.25 L-0.62,-0.72 L-0.18,-0.45 Z'
const HALF_LEAF_D =
  'M0,-1 L0.18,-0.45 L0.62,-0.72 L0.48,-0.25 L1,-0.05 L0.55,0.2 L0.7,0.62 L0.25,0.42 L0.12,0.95 L0,0.6 L0.02,0.2 L-0.03,-0.4 Z'

const f = (v) => Math.round(v * 10) / 10
const rng = (seed) => {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const at = (o) =>
  Object.entries(o || {})
    .filter(([, v]) => v !== undefined && v !== null && v !== false)
    .map(([k, v]) => `${k}="${v}"`)
    .join(' ')
const S = (tag, attrs, kids) => {
  const a = at(attrs)
  if (kids === undefined || kids === null || kids === '') return `<${tag}${a ? ' ' + a : ''}/>`
  return `<${tag}${a ? ' ' + a : ''}>${Array.isArray(kids) ? kids.join('') : kids}</${tag}>`
}
const rect = (x, y, w, h, o) => S('rect', { x: f(x), y: f(y), width: f(w), height: f(h), ...o })
const circ = (cx, cy, r, o) => S('circle', { cx: f(cx), cy: f(cy), r: f(r), ...o })
const ell = (cx, cy, rx, ry, o) => S('ellipse', { cx: f(cx), cy: f(cy), rx: f(rx), ry: f(ry), ...o })
const ln = (x1, y1, x2, y2, o) => S('line', { x1: f(x1), y1: f(y1), x2: f(x2), y2: f(y2), ...o })
const poly = (pts, o) => S('polygon', { points: pts.map((p) => `${f(p[0])},${f(p[1])}`).join(' '), ...o })
const path = (d, o) => S('path', { d, ...o })
const g = (kids, o) => S('g', o, kids)
const stopsOf = (stops) =>
  stops.map(([off, col, op]) => S('stop', { offset: off, 'stop-color': col, ...(op !== undefined ? { 'stop-opacity': op } : {}) })).join('')
const lg = (id, x1, y1, x2, y2, stops) => S('linearGradient', { id, x1, y1, x2, y2 }, stopsOf(stops))
const rg = (id, cx, cy, r, stops) => S('radialGradient', { id, cx, cy, r }, stopsOf(stops))

const makeDefs = () => {
  const items = []
  return {
    lg: (id, x1, y1, x2, y2, stops) => (items.push(lg(id, x1, y1, x2, y2, stops)), `url(#${id})`),
    rg: (id, cx, cy, r, stops) => (items.push(rg(id, cx, cy, r, stops)), `url(#${id})`),
    raw: (s) => items.push(s),
    out: () => `<defs>${items.join('')}</defs>`,
  }
}

const doc = (w, h, defs, body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" shape-rendering="geometricPrecision"><defs><path id="lf" d="${LEAF_D}"/><path id="hlf" d="${HALF_LEAF_D}"/></defs>${defs}${body}</svg>`

/** 单片枫叶（复用 defs 中的路径） */
const leaf = (x, y, s, rot, fill, op) =>
  S('use', { 'xlink:href': '#lf', transform: `translate(${f(x)} ${f(y)}) rotate(${f(rot)}) scale(${f(s)})`, fill, ...(op !== undefined ? { opacity: op } : {}) })
const halfLeaf = (x, y, s, rot, fill, op) =>
  S('use', { 'xlink:href': '#hlf', transform: `translate(${f(x)} ${f(y)}) rotate(${f(rot)}) scale(${f(s)})`, fill, ...(op !== undefined ? { opacity: op } : {}) })

/* ------------------------------------------------------------------ 通用母题 */
const LEAF_DAY = ['#b93226', '#d0503a', '#8f231c', '#e07a4f']
const LEAF_DUSK = ['#7d2520', '#96342a', '#5e1c1c', '#b0563c']
const LEAF_NIGHT = ['#3d1c24', '#4f2229', '#2c1620', '#6a2b2b']

/** 水墨山脊：尖峰 + 下凹谷线 */
function ridge({ seed, base, amp, n = 6, w = 1920, bottom = 1080, fill, op = 1, stroke = 0 }) {
  const r = rng(seed)
  const p = []
  for (let i = 0; i <= n; i++) p.push([(w / n) * i, base - amp * (0.3 + r() * 0.7)])
  let d = `M-40,${f(bottom)} L-40,${f(p[0][1])}`
  for (let i = 1; i < p.length; i++) {
    const [x0, y0] = p[i - 1]
    const [x1, y1] = p[i]
    d += ` Q${f((x0 + x1) / 2)},${f(Math.max(y0, y1) + amp * 0.2)} ${f(x1)},${f(y1)}`
  }
  d += ` L${w + 40},${f(bottom)} Z`
  return path(d, { fill, opacity: op, ...(stroke ? { stroke: C.line, 'stroke-width': stroke, 'stroke-linejoin': 'round' } : {}) })
}

/** 横向薄雾带（渐变，避免模糊滤镜） */
function mist(D, id, y, h, color, op = 0.6, w = 1920) {
  const fill = D.lg(id, 0, 0, 0, 1, [
    [0, color, 0],
    [0.45, color, op],
    [1, color, 0],
  ])
  return rect(0, y, w, h, { fill })
}

/** 枫树：树干 + 枝 + 色块树冠 */
function mapleTree({ x, y, s = 1, seed = 1, cols = LEAF_DAY, trunk = '#4a342b', lean = 0, blobs = 16, spread = 120 }) {
  const r = rng(seed)
  const h = 300 * s
  const tx = x + lean * s
  const parts = []
  parts.push(
    path(
      `M${f(x - 16 * s)},${f(y)} Q${f(x - 6 * s + lean * s * 0.4)},${f(y - h * 0.5)} ${f(tx - 5 * s)},${f(y - h)} L${f(tx + 5 * s)},${f(y - h)} Q${f(x + 8 * s + lean * s * 0.4)},${f(y - h * 0.5)} ${f(x + 18 * s)},${f(y)} Z`,
      { fill: trunk, ...LS },
    ),
  )
  for (let i = 0; i < 5; i++) {
    const by = y - h * (0.42 + i * 0.12)
    const dir = i % 2 ? 1 : -1
    const len = (80 + r() * 70) * s
    parts.push(
      path(`M${f(tx)},${f(by)} q${f(dir * len * 0.5)},${f(-len * 0.3)} ${f(dir * len)},${f(-len * 0.6)}`, {
        fill: 'none',
        stroke: C.line,
        'stroke-width': f(6 * s),
        'stroke-linecap': 'round',
      }),
    )
  }
  for (let i = 0; i < blobs; i++) {
    const a = r() * Math.PI * 2
    const rad = Math.sqrt(r()) * spread * s
    const cx = tx + Math.cos(a) * rad * 1.3
    const cy = y - h + Math.sin(a) * rad * 0.7
    parts.push(ell(cx, cy, (36 + r() * 34) * s, (24 + r() * 22) * s, { fill: cols[i % cols.length], opacity: 0.94 }))
  }
  return g(parts)
}

/** 散落枫叶 */
function leaves({ seed, n, x0, y0, x1, y1, size = 14, cols = [C.maple], op = 1 }) {
  const r = rng(seed)
  const out = []
  for (let i = 0; i < n; i++) {
    const x = x0 + r() * (x1 - x0)
    const y = y0 + r() * (y1 - y0)
    const s = size * (0.6 + r() * 0.8)
    out.push(leaf(x, y, s, r() * 360, cols[i % cols.length], op))
  }
  return out.join('')
}

/** 飞檐屋顶：ridge 宽 w*0.26，檐角上翘 */
function roof(cx, top, w, h, { fill = '#2b2f3a', flare = 0.1, ridgeW = 0.26, line = true, tiles = 0 } = {}) {
  const rw = w * ridgeW
  const lx = cx - w / 2 - w * flare
  const rx = cx + w / 2 + w * flare
  const ey = top + h
  const parts = []
  parts.push(
    path(
      `M${f(cx - rw)},${f(top)} L${f(cx + rw)},${f(top)} Q${f(cx + w * 0.4)},${f(top + h * 0.62)} ${f(rx)},${f(ey - h * 0.12)} L${f(rx - w * flare * 0.6)},${f(ey)} L${f(lx + w * flare * 0.6)},${f(ey)} L${f(lx)},${f(ey - h * 0.12)} Q${f(cx - w * 0.4)},${f(top + h * 0.62)} ${f(cx - rw)},${f(top)} Z`,
      { fill, ...(line ? LS : {}) },
    ),
  )
  parts.push(rect(cx - rw - 6, top - 8, rw * 2 + 12, 10, { fill: C.line, rx: 4 }))
  for (let i = 1; i <= tiles; i++) {
    const t = i / (tiles + 1)
    const x = cx - rw + rw * 2 * t
    parts.push(ln(x, top + 6, cx + (x - cx) * (1 + flare * 1.6), ey - 4, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.35 }))
  }
  return g(parts)
}

/** 殿宇：台基 + 墙 + 柱 + 屋顶 */
function hall({ x, y, w, h, roofH = h * 0.55, wall = '#d8c8a6', roofFill = '#2b2f3a', cols = 4, colFill = '#8f2a22', door = '#5a2a22', base = 0.12 }) {
  const parts = []
  const bh = h * base
  parts.push(rect(x - w * 0.06, y - bh, w * 1.12, bh, { fill: '#b9ab90', ...LS }))
  parts.push(rect(x, y - bh - h, w, h, { fill: wall, ...LS }))
  const cw = Math.max(6, w * 0.022)
  for (let i = 0; i <= cols; i++) {
    const cx = x + (w / cols) * i - cw / 2
    parts.push(rect(cx, y - bh - h, cw, h, { fill: colFill, ...LS }))
  }
  if (door) parts.push(rect(x + w * 0.5 - w * 0.09, y - bh - h * 0.72, w * 0.18, h * 0.72, { fill: door, ...LS }))
  parts.push(roof(x + w / 2, y - bh - h - roofH, w * 1.18, roofH, { fill: roofFill }))
  return g(parts)
}

/** 灯笼 */
function lantern({ x, y, w = 56, h = 76, fill = '#c9382b', glow, ribs = 4 }) {
  const parts = []
  if (glow) parts.push(circ(x, y, w * 1.5, { fill: glow }))
  parts.push(ell(x, y, w / 2, h / 2, { fill, ...LS }))
  for (let i = 1; i <= ribs; i++) {
    const t = i / (ribs + 1)
    parts.push(
      ell(x, y, (w / 2) * Math.sin(Math.PI * t), h / 2, { fill: 'none', stroke: C.line, 'stroke-width': 1.2, opacity: 0.35 }),
    )
  }
  parts.push(rect(x - w * 0.2, y - h / 2 - 7, w * 0.4, 9, { fill: C.line, rx: 2 }))
  parts.push(rect(x - w * 0.2, y + h / 2 - 2, w * 0.4, 9, { fill: C.line, rx: 2 }))
  parts.push(ln(x, y + h / 2 + 7, x, y + h / 2 + 26, { stroke: C.gold, 'stroke-width': 3, 'stroke-linecap': 'round' }))
  return g(parts)
}

/** 前景压暗（下方对话框安全区之上仍保持通透） */
function vignette(D, id = 'vg', color = '#0d0b10', op = 0.55) {
  const fill = D.lg(id, 0, 0, 0, 1, [
    [0, color, op * 0.55],
    [0.3, color, 0],
    [0.7, color, 0],
    [1, color, op],
  ])
  return rect(0, 0, 1920, 1080, { fill })
}

/* ------------------------------------------------------------------ 曲线小工具 */
/** 过中点的平滑折线 */
const smooth = (pts) => {
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`
  for (let i = 1; i < pts.length - 1; i++) {
    d += ` Q${f(pts[i][0])},${f(pts[i][1])} ${f((pts[i][0] + pts[i + 1][0]) / 2)},${f((pts[i][1] + pts[i + 1][1]) / 2)}`
  }
  const l = pts[pts.length - 1]
  return `${d} L${f(l[0])},${f(l[1])}`
}
/** 左右两条边围成的带状路径 */
const ribbon = (L, R) => `${smooth(L)} ${smooth([...R].reverse()).replace('M', 'L')} Z`

/* ------------------------------------------------------------------ 资产注册 */
const ASSETS = []
/**
 * 站点是 StaticWeb，静态产物超过 99 个文件会被迫切换部署类型（需另行授权）。
 * 因此本批不产出未被剧情引用的可选资产；需要时把 id 从这里移除并重新生成。
 */
const OMIT = new Set(['world-fengguo-map', 'ui-maple-corner'])
/**
 * 已由 AI 位图（webp）替换的资产，登记在 scripts/art/raster-assets.json。
 * 元数据（名称、描述、characterId、sceneId）仍以这里的 reg() 为准，
 * 但不再产出 SVG：清单里的 filePath 指向同名 .webp，版本号取登记值。
 */
const RASTER = new Map(
  JSON.parse(readFileSync(join(ROOT, 'scripts', 'art', 'raster-assets.json'), 'utf8')).map((r) => [r.assetId, r]),
)
const reg = (meta, svg) => {
  if (OMIT.has(meta.assetId)) return
  const raster = RASTER.get(meta.assetId)
  if (raster) ASSETS.push({ ...meta, raster })
  else ASSETS.push({ ...meta, svg })
}

/* ================================================================ 背景 */
reg(
  {
    assetId: 'bg-fengguo-capital',
    assetType: 'background',
    name: '枫国王城',
    description: '秋日白昼，枫林掩映下的王城与远处宫城。',
    file: 'backgrounds/bg-fengguo-capital.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-city',
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#c4d3d1'], [0.5, '#eadfca'], [1, '#f3ead8']]) }))
    b.push(circ(1400, 210, 150, { fill: D.rg('glow', 0.5, 0.5, 0.5, [[0, '#fff6e0', 0.8], [1, '#fff6e0', 0]]) }))
    b.push(circ(1400, 210, 70, { fill: '#fbf3df' }))
    b.push(ridge({ seed: 11, base: 600, amp: 280, n: 7, fill: '#c2cfcc' }))
    b.push(ridge({ seed: 23, base: 640, amp: 220, n: 6, fill: '#a3b6b2' }))
    b.push(mist(D, 'm1', 430, 200, '#f3ead8', 0.8))
    // 宫城高台
    b.push(
      g([
        rect(520, 500, 880, 110, { fill: '#c9b89a', ...LS }),
        rect(500, 488, 920, 16, { fill: '#b3a283', ...LS }),
        hall({ x: 740, y: 500, w: 440, h: 130, roofH: 86, cols: 6 }),
        hall({ x: 560, y: 500, w: 160, h: 84, roofH: 54, cols: 3 }),
        hall({ x: 1200, y: 500, w: 160, h: 84, roofH: 54, cols: 3 }),
        rect(1410, 350, 74, 260, { fill: '#b9ab90', ...LS }),
        rect(1398, 342, 98, 12, { fill: '#a39479', ...LS }),
        hall({ x: 1390, y: 342, w: 114, h: 52, roofH: 42, cols: 2, base: 0.08 }),
      ]),
    )
    b.push(mist(D, 'm2', 540, 130, '#f3ead8', 0.7))
    // 城墙与城楼
    let cren = 'M0,600'
    for (let x = 0; x < 1920; x += 44) cren += ' v-16 h26 v16'
    cren += ' L1920,690 L0,690 Z'
    b.push(path(cren, { fill: '#b5a488', ...LS }))
    for (let x = 0; x < 1920; x += 220) b.push(rect(x + 60, 600, 10, 90, { fill: '#a39479', opacity: 0.7 }))
    b.push(hall({ x: 850, y: 612, w: 220, h: 62, roofH: 50, cols: 4, door: '#3a2420', wall: '#a53a2c' }))
    b.push(rect(912, 640, 96, 50, { fill: '#2a1f1c', rx: 40 }))
    // 枫林
    const grove = [
      [120, 700, 0.9, 3], [330, 716, 0.7, 5], [520, 704, 0.8, 7], [700, 722, 0.62, 9], [1240, 720, 0.66, 13],
      [1420, 706, 0.82, 15], [1620, 716, 0.7, 17], [1810, 700, 0.95, 19],
    ]
    for (const [x, y, s, seed] of grove) b.push(mapleTree({ x, y, s, seed, cols: LEAF_DAY }))
    // 地面与御道
    b.push(rect(0, 700, 1920, 380, { fill: D.lg('gnd', 0, 0, 0, 1, [[0, '#d8c7a4'], [1, '#a88c66']]) }))
    b.push(path('M930,690 Q900,780 760,860 Q640,940 560,1080 L1360,1080 Q1260,940 1120,860 Q1010,780 990,690 Z', { fill: '#e6d8ba', ...LS }))
    for (let i = 0; i < 6; i++) b.push(ln(880 - i * 60, 760 + i * 56, 1040 + i * 60, 760 + i * 56, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.25 }))
    b.push(leaves({ seed: 41, n: 46, x0: 0, y0: 720, x1: 1920, y1: 1060, size: 15, cols: LEAF_DAY, op: 0.9 }))
    // 左上前景枫枝
    b.push(path('M-20,40 Q200,90 380,210 Q470,260 560,250', { fill: 'none', stroke: C.line, 'stroke-width': 16, 'stroke-linecap': 'round' }))
    b.push(path('M180,110 Q260,220 240,330', { fill: 'none', stroke: C.line, 'stroke-width': 9, 'stroke-linecap': 'round' }))
    const fr = rng(77)
    for (let i = 0; i < 30; i++) {
      const t = fr()
      const x = 20 + t * 560 + (fr() - 0.5) * 120
      const y = 60 + t * 200 + (fr() - 0.5) * 150
      b.push(leaf(x, y, 20 + fr() * 16, fr() * 360, LEAF_DAY[i % 4]))
    }
    b.push(leaves({ seed: 5, n: 14, x0: 200, y0: 150, x1: 1800, y1: 700, size: 13, cols: LEAF_DAY }))
    b.push(vignette(D, 'vg', '#3a2418', 0.35))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'bg-wusheng-street',
    assetType: 'background',
    name: '无声之城街道',
    description: '青石长街，铺门紧闭，摊位空荡，不见人声。',
    file: 'backgrounds/bg-wusheng-street.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-wusheng-street',
  },
  (() => {
    const D = makeDefs()
    const b = []
    const VX = 960
    const VY = 520
    const X = (s, side) => VX + side * 960 * s
    const TOP = (s) => VY - 430 * s
    const BASE = (s) => VY + 540 * s
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#aeb8ba'], [0.45, '#d6d6cc'], [1, '#e6e0d2']]) }))
    b.push(ridge({ seed: 31, base: 500, amp: 150, n: 8, fill: '#b8c1c1' }))
    b.push(mist(D, 'm1', 380, 170, '#e6e0d2', 0.85))
    // 街道尽头：紧闭的坊门
    b.push(rect(700, 430, 520, 190, { fill: '#9d9482', ...LS }))
    b.push(roof(960, 340, 560, 96, { fill: '#39404a' }))
    b.push(rect(900, 470, 120, 150, { fill: '#3d2b25', ...LS }))
    b.push(ln(960, 470, 960, 620, { stroke: C.line, 'stroke-width': 3 }))
    b.push(rect(892, 540, 136, 12, { fill: C.line, rx: 3 }))
    b.push(mist(D, 'm2', 540, 120, '#e6e0d2', 0.7))
    // 石板街
    b.push(poly([[0, 1080], [X(1, -1), BASE(1)], [X(0.19, -1), BASE(0.19)], [X(0.19, 1), BASE(0.19)], [X(1, 1), BASE(1)], [1920, 1080]], { fill: D.lg('road', 0, 0, 0, 1, [[0, '#b9b6aa'], [1, '#8d8a80']]), ...LS }))
    for (let i = -6; i <= 6; i++) b.push(ln(VX + i * 26, BASE(0.19), VX + i * 190, 1080, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.3 }))
    for (const s of [0.24, 0.31, 0.41, 0.55, 0.75, 1.0]) {
      b.push(ln(X(s, -1), BASE(s), X(s, 1), BASE(s), { stroke: C.line, 'stroke-width': 1.5, opacity: 0.28 }))
    }
    // 两侧铺面
    const depths = [1.0, 0.7, 0.5, 0.36, 0.26, 0.19]
    const walls = ['#cfc5b0', '#c3b9a4', '#d3c9b3', '#bfb5a0', '#cbc1ab']
    for (const side of [-1, 1]) {
      for (let i = 0; i < depths.length - 1; i++) {
        const s0 = depths[i]
        const s1 = depths[i + 1]
        const wallFill = walls[(i + (side > 0 ? 2 : 0)) % walls.length]
        b.push(poly([[X(s0, side), TOP(s0)], [X(s1, side), TOP(s1)], [X(s1, side), BASE(s1)], [X(s0, side), BASE(s0)]], { fill: wallFill, ...LS }))
        b.push(poly([[X(s0, side), TOP(s0) - 130 * s0], [X(s1, side), TOP(s1) - 130 * s1], [X(s1, side), TOP(s1) + 14 * s1], [X(s0, side), TOP(s0) + 14 * s0]], { fill: '#39404a', ...LS }))
        // 紧闭的铺门 + 门闩
        const m = (s0 + s1) / 2
        const pad = (s0 - s1) * 0.12
        const a = s0 - pad
        const c = s1 + pad
        const dt = (s) => VY - 250 * s
        b.push(poly([[X(a, side), dt(a)], [X(c, side), dt(c)], [X(c, side), BASE(c)], [X(a, side), BASE(a)]], { fill: '#5a3a30', ...LS }))
        b.push(poly([[X(m, side), dt(m)], [X(m, side), BASE(m)]], { fill: 'none', stroke: C.line, 'stroke-width': 2 }))
        b.push(poly([[X(a, side), VY + 120 * a], [X(c, side), VY + 120 * c], [X(c, side), VY + 150 * c], [X(a, side), VY + 150 * a]], { fill: '#2a1f1c' }))
        // 无字招幌
        const hx = (s0 + s1) / 2
        b.push(poly([[X(hx, side) - 16 * hx, TOP(hx) + 30 * hx], [X(hx, side) + 16 * hx, TOP(hx) + 30 * hx], [X(hx, side) + 16 * hx, TOP(hx) + 170 * hx], [X(hx, side) - 16 * hx, TOP(hx) + 170 * hx]], { fill: '#8c8f8a', ...LS }))
      }
    }
    // 空荡摊位
    const stall = (x, y, s) =>
      g([
        rect(x - 110 * s, y - 14 * s, 220 * s, 14 * s, { fill: '#7a5a44', ...LS }),
        rect(x - 100 * s, y, 12 * s, 110 * s, { fill: '#6b4c3a', ...LS }),
        rect(x + 88 * s, y, 12 * s, 110 * s, { fill: '#6b4c3a', ...LS }),
        rect(x - 104 * s, y - 190 * s, 10 * s, 180 * s, { fill: '#6b4c3a', ...LS }),
        rect(x + 94 * s, y - 190 * s, 10 * s, 180 * s, { fill: '#6b4c3a', ...LS }),
        poly([[x - 130 * s, y - 180 * s], [x + 130 * s, y - 180 * s], [x + 146 * s, y - 130 * s], [x - 146 * s, y - 130 * s]], { fill: '#9a9d98', ...LS }),
        poly([[x + 30 * s, y + 110 * s], [x + 96 * s, y + 96 * s], [x + 100 * s, y + 110 * s], [x + 34 * s, y + 124 * s]], { fill: '#7a5a44', ...LS }),
      ])
    b.push(stall(430, 720, 0.9))
    b.push(stall(1500, 700, 0.7))
    b.push(leaves({ seed: 8, n: 16, x0: 100, y0: 640, x1: 1820, y1: 1040, size: 13, cols: ['#8f3027', '#a34a35'], op: 0.8 }))
    b.push(leaves({ seed: 9, n: 6, x0: 200, y0: 120, x1: 1700, y1: 520, size: 12, cols: ['#8f3027'], op: 0.7 }))
    b.push(vignette(D, 'vg', '#1a1c22', 0.5))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'bg-palace-hall',
    assetType: 'background',
    name: '王宫·承明殿',
    description: '殿柱高耸，御案上奏折堆叠，烛台摇曳。',
    file: 'backgrounds/bg-palace-hall.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-palace-hall',
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('wall', 0, 0, 0, 1, [[0, '#2b1e1c'], [0.6, '#47302a'], [1, '#2a1c1a']]) }))
    // 梁枋
    b.push(rect(0, 0, 1920, 96, { fill: '#5a2019', ...LS }))
    b.push(rect(0, 96, 1920, 34, { fill: '#3f2a20', ...LS }))
    for (let x = 40; x < 1920; x += 120) b.push(rect(x, 30, 76, 40, { fill: C.gold, opacity: 0.75, rx: 4 }))
    // 殿柱
    for (const cx of [200, 1720]) {
      b.push(rect(cx - 70, 0, 140, 900, { fill: D.lg('col', 0, 0, 1, 0, [[0, '#6d1c17'], [0.5, '#a83228'], [1, '#6d1c17']]), ...LS }))
      b.push(rect(cx - 80, 700, 160, 36, { fill: C.gold, ...LS }))
      b.push(rect(cx - 96, 860, 192, 46, { fill: '#8f7446', ...LS }))
      for (let i = 0; i < 4; i++) b.push(circ(cx, 180 + i * 120, 26, { fill: 'none', stroke: C.gold, 'stroke-width': 4, opacity: 0.7 }))
    }
    // 屏风
    b.push(g([
      rect(600, 200, 720, 440, { fill: '#4a2f22', ...LS }),
      rect(624, 224, 220, 392, { fill: '#d9c9a3', ...LS }),
      rect(850, 224, 220, 392, { fill: '#dccda8', ...LS }),
      rect(1076, 224, 220, 392, { fill: '#d9c9a3', ...LS }),
      path('M624,520 Q700,400 760,470 Q820,380 844,440 L844,616 L624,616 Z', { fill: '#8b9a94', opacity: 0.8 }),
      path('M850,470 Q930,330 1010,430 Q1040,400 1070,440 L1070,616 L850,616 Z', { fill: '#74848a', opacity: 0.8 }),
      path('M1076,500 Q1150,380 1220,450 Q1260,420 1296,470 L1296,616 L1076,616 Z', { fill: '#8b9a94', opacity: 0.8 }),
      circ(1150, 300, 34, { fill: '#b93226', opacity: 0.75 }),
    ]))
    // 御阶
    b.push(rect(380, 640, 1160, 46, { fill: '#6b5440', ...LS }))
    b.push(rect(300, 686, 1320, 50, { fill: '#5a4634', ...LS }))
    // 地面
    b.push(rect(0, 736, 1920, 344, { fill: D.lg('floor', 0, 0, 0, 1, [[0, '#3a2a26'], [1, '#1b1414']]) }))
    for (let i = -8; i <= 8; i++) b.push(ln(960 + i * 80, 736, 960 + i * 190, 1080, { stroke: C.gold, 'stroke-width': 1.2, opacity: 0.22 }))
    b.push(poly([[700, 736], [1220, 736], [1420, 1080], [500, 1080]], { fill: '#7a1f1a', opacity: 0.85, ...LS }))
    // 御案
    b.push(g([
      rect(560, 560, 800, 46, { fill: '#6d3a26', ...LS }),
      rect(590, 606, 740, 160, { fill: '#4f2a1d', ...LS }),
      rect(620, 630, 680, 112, { fill: 'none', stroke: C.gold, 'stroke-width': 4, opacity: 0.8 }),
      rect(560, 752, 800, 22, { fill: '#3a1f16', ...LS }),
    ]))
    // 奏折
    const book = (x, y, w, h, c) => g([rect(x, y, w, h, { fill: c, ...LS }), rect(x, y + h * 0.35, w, 6, { fill: C.gold })])
    for (let i = 0; i < 5; i++) b.push(book(650 + (i % 2) * 6, 536 - i * 22, 150, 22, i % 2 ? '#d9c9a3' : '#c9b88e'))
    for (let i = 0; i < 3; i++) b.push(book(1130 - (i % 2) * 6, 540 - i * 22, 140, 22, i % 2 ? '#cfc09a' : '#dccfae'))
    b.push(book(900, 530, 130, 30, '#e2d6b6'))
    // 烛台
    const candle = (x, y) =>
      g([
        circ(x, y - 96, 90, { fill: D.rg('cg', 0.5, 0.5, 0.5, [[0, '#ffd98a', 0.75], [1, '#ffd98a', 0]]) }),
        path(`M${x},${y - 120} q14,22 0,40 q-14,-18 0,-40 Z`, { fill: '#ffcf6b', stroke: C.line, 'stroke-width': 1.5 }),
        rect(x - 9, y - 80, 18, 62, { fill: '#e6d8ba', ...LS }),
        rect(x - 26, y - 20, 52, 12, { fill: C.gold, ...LS }),
        rect(x - 14, y - 8, 28, 40, { fill: C.gold, ...LS }),
        rect(x - 36, y + 32, 72, 14, { fill: '#8f7446', ...LS }),
      ])
    b.push(candle(700, 528))
    b.push(candle(1220, 528))
    // 宫灯
    b.push(ln(520, 130, 520, 210, { stroke: C.line, 'stroke-width': 3 }))
    b.push(lantern({ x: 520, y: 260, w: 84, h: 110, fill: '#d98a3a', glow: D.rg('lg', 0.5, 0.5, 0.5, [[0, '#ffd98a', 0.6], [1, '#ffd98a', 0]]) }))
    b.push(ln(1400, 130, 1400, 210, { stroke: C.line, 'stroke-width': 3 }))
    b.push(lantern({ x: 1400, y: 260, w: 84, h: 110, fill: '#d98a3a', glow: D.rg('lg2', 0.5, 0.5, 0.5, [[0, '#ffd98a', 0.6], [1, '#ffd98a', 0]]) }))
    b.push(vignette(D, 'vg', '#0c0808', 0.6))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'bg-ruyi-interior',
    assetType: 'background',
    name: '如意坊室内',
    description: '木窗透光，青灯静燃，案上是信笺与药碗。',
    file: 'backgrounds/bg-ruyi-interior.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-ruyi',
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('wall', 0, 0, 0, 1, [[0, '#5a3d2c'], [0.6, '#7c583e'], [1, '#4a3226']]) }))
    b.push(rect(0, 0, 1920, 70, { fill: '#3a261c', ...LS }))
    b.push(rect(0, 70, 1920, 20, { fill: '#2a1a14' }))
    for (const x of [130, 1710]) b.push(rect(x, 0, 80, 800, { fill: '#4a3024', ...LS }))
    // 木窗
    const wx = 330
    const wy = 170
    const ww = 520
    const wh = 400
    b.push(rect(wx - 26, wy - 26, ww + 52, wh + 52, { fill: '#3a261c', ...LS }))
    b.push(rect(wx, wy, ww, wh, { fill: D.lg('win', 0, 0, 0, 1, [[0, '#fbf4e2'], [1, '#f0dfba']]) }))
    b.push(path(`M${wx},${wy + 230} Q${wx + 150},${wy + 130} ${wx + 300},${wy + 210} Q${wx + 420},${wy + 120} ${wx + ww},${wy + 200} L${wx + ww},${wy + wh} L${wx},${wy + wh} Z`, { fill: '#d98a6a', opacity: 0.5 }))
    b.push(path(`M${wx + 60},${wy + wh} Q${wx + 200},${wy + 250} ${wx + 330},${wy + 300} Q${wx + 430},${wy + 240} ${wx + ww},${wy + 320} L${wx + ww},${wy + wh} Z`, { fill: '#b93226', opacity: 0.4 }))
    for (let i = 1; i < 4; i++) b.push(ln(wx + (ww / 4) * i, wy, wx + (ww / 4) * i, wy + wh, { stroke: '#3a261c', 'stroke-width': 10 }))
    for (let i = 1; i < 3; i++) b.push(ln(wx, wy + (wh / 3) * i, wx + ww, wy + (wh / 3) * i, { stroke: '#3a261c', 'stroke-width': 10 }))
    b.push(leaves({ seed: 3, n: 5, x0: wx + 40, y0: wy + 40, x1: wx + ww - 40, y1: wy + wh - 40, size: 12, cols: LEAF_DAY, op: 0.8 }))
    // 透光
    b.push(poly([[wx, wy + wh], [wx + ww, wy + wh], [1560, 1080], [760, 1080]], { fill: D.lg('shaft', 0, 0, 0, 1, [[0, '#fff3d6', 0.34], [1, '#fff3d6', 0.02]]) }))
    // 挂轴
    b.push(g([
      rect(930, 150, 150, 330, { fill: '#f3ead8', ...LS }),
      rect(930, 150, 150, 20, { fill: '#3a261c' }),
      rect(930, 470, 150, 14, { fill: '#3a261c' }),
      path('M944,400 Q980,300 1010,350 Q1040,310 1066,380 L1066,440 L944,440 Z', { fill: '#7b8a86', opacity: 0.85 }),
      circ(1040, 230, 12, { fill: '#b93226' }),
    ]))
    // 药柜
    const sx = 1230
    b.push(rect(sx, 170, 420, 460, { fill: '#4a3024', ...LS }))
    for (let r = 0; r < 4; r++) {
      const y = 170 + r * 115
      b.push(rect(sx + 12, y + 12, 396, 92, { fill: '#6b4a36', ...LS }))
      for (let c = 0; c < 4; c++) {
        const jx = sx + 34 + c * 94
        b.push(rndJar(jx, y + 104, r * 4 + c))
      }
    }
    function rndJar(x, y, k) {
      const fills = ['#d9c9a3', '#7fb8a8', '#b08d57', '#c9b88e']
      const h = 46 + ((k * 7) % 5) * 6
      return g([
        rect(x, y - h, 52, h, { fill: fills[k % 4], ...LS, rx: 8 }),
        rect(x + 10, y - h - 10, 32, 12, { fill: '#3a261c', rx: 3 }),
        rect(x + 12, y - h * 0.6, 28, 12, { fill: '#f3ead8', opacity: 0.8 }),
      ])
    }
    // 地板
    b.push(rect(0, 790, 1920, 290, { fill: D.lg('floor', 0, 0, 0, 1, [[0, '#6b4a36'], [1, '#3a261c']]) }))
    for (let i = 0; i < 9; i++) b.push(ln(0, 800 + i * 34, 1920, 800 + i * 34, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.35 }))
    // 长案
    b.push(g([
      rect(540, 640, 840, 30, { fill: '#8a6244', ...LS }),
      rect(570, 670, 780, 110, { fill: '#5a3a28', ...LS }),
      rect(600, 690, 720, 70, { fill: 'none', stroke: C.gold, 'stroke-width': 3, opacity: 0.7 }),
      rect(570, 780, 40, 60, { fill: '#4a2f20', ...LS }),
      rect(1310, 780, 40, 60, { fill: '#4a2f20', ...LS }),
    ]))
    // 青灯
    b.push(g([
      circ(700, 540, 150, { fill: D.rg('lampglow', 0.5, 0.5, 0.5, [[0, '#9fe0cf', 0.6], [1, '#9fe0cf', 0]]) }),
      rect(672, 628, 56, 12, { fill: '#3a261c', rx: 3 }),
      rect(692, 580, 16, 50, { fill: '#8f7446', ...LS }),
      ell(700, 540, 46, 54, { fill: D.lg('shade', 0, 0, 0, 1, [[0, '#b9e6da'], [1, '#5fa596']]), ...LS }),
      rect(672, 482, 56, 12, { fill: '#3a261c', rx: 3 }),
      path('M690,520 q10,-16 20,0 q-10,22 -20,0 Z', { fill: '#fff3d6', opacity: 0.9 }),
    ]))
    // 信笺
    b.push(g([
      poly([[840, 640], [870, 606], [1010, 606], [980, 640]], { fill: '#f3ead8', ...LS }),
      poly([[900, 640], [930, 612], [1070, 612], [1040, 640]], { fill: '#fbf4e2', ...LS }),
      ln(930, 620, 1040, 620, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.5 }),
      ln(922, 629, 1032, 629, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.5 }),
      rect(1080, 622, 90, 18, { fill: '#e6d8ba', ...LS }),
    ]))
    // 药碗
    b.push(g([
      path('M1150,600 Q1150,640 1200,640 Q1250,640 1250,600 Z', { fill: '#3f3a36', ...LS }),
      ell(1200, 600, 50, 12, { fill: '#6b4a36', ...LS }),
      rect(1176, 640, 48, 8, { fill: '#2a2420' }),
      path('M1186,580 q-14,-22 0,-44', { fill: 'none', stroke: '#f3ead8', 'stroke-width': 4, 'stroke-linecap': 'round', opacity: 0.6 }),
      path('M1214,584 q14,-22 0,-46', { fill: 'none', stroke: '#f3ead8', 'stroke-width': 4, 'stroke-linecap': 'round', opacity: 0.5 }),
    ]))
    b.push(g([rect(1290, 590, 44, 50, { fill: '#5a3a28', ...LS }), ln(1300, 590, 1292, 540, { stroke: C.line, 'stroke-width': 5, 'stroke-linecap': 'round' }), ln(1320, 590, 1330, 536, { stroke: C.line, 'stroke-width': 5, 'stroke-linecap': 'round' })]))
    b.push(vignette(D, 'vg', '#1a0f0a', 0.5))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'bg-ruyi-gate',
    assetType: 'background',
    name: '如意坊门口',
    description: '老枫树下的如意坊门脸，檐下悬着青灯。',
    file: 'backgrounds/bg-ruyi-gate.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-ruyi-gate',
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#d6c4a6'], [0.45, '#efd9b4'], [1, '#f3ead8']]) }))
    b.push(ridge({ seed: 51, base: 600, amp: 210, n: 7, fill: '#cdbfad' }))
    b.push(mist(D, 'm1', 500, 160, '#f3ead8', 0.8))
    b.push(hall({ x: 60, y: 660, w: 280, h: 96, roofH: 62, cols: 3, wall: '#c9bda6', roofFill: '#4a4f58' }))
    b.push(hall({ x: 1590, y: 660, w: 300, h: 100, roofH: 66, cols: 3, wall: '#c9bda6', roofFill: '#4a4f58' }))
    // 地面
    b.push(rect(0, 760, 1920, 320, { fill: D.lg('gnd', 0, 0, 0, 1, [[0, '#cfc2a8'], [1, '#8f8470']]) }))
    for (let i = 0; i < 6; i++) b.push(ln(0, 790 + i * 50, 1920, 790 + i * 50, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.25 }))
    for (let i = 0; i < 12; i++) b.push(ln(80 + i * 160, 760, 20 + i * 190, 1080, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.2 }))
    // 门脸
    b.push(g([
      rect(700, 320, 860, 450, { fill: '#b79e7c', ...LS }),
      rect(700, 320, 860, 40, { fill: '#5a3a2a', ...LS }),
      roof(1130, 160, 1000, 170, { fill: '#3a3f48', tiles: 12 }),
      rect(1010, 450, 240, 320, { fill: '#4a2f22', ...LS }),
      ln(1130, 450, 1130, 770, { stroke: C.line, 'stroke-width': 3 }),
      circ(1112, 610, 8, { fill: C.gold }), circ(1148, 610, 8, { fill: C.gold }),
      rect(740, 470, 180, 210, { fill: '#dccda8', ...LS }),
      rect(1340, 470, 180, 210, { fill: '#dccda8', ...LS }),
      rect(1010, 356, 240, 64, { fill: '#2a1f1c', ...LS }),
      rect(1022, 368, 216, 40, { fill: 'none', stroke: C.gold, 'stroke-width': 3 }),
      rect(940, 770, 380, 26, { fill: '#a39479', ...LS }),
      rect(900, 796, 460, 26, { fill: '#96886e', ...LS }),
    ]))
    for (const x of [740, 1340]) {
      for (let i = 1; i < 3; i++) b.push(ln(x + i * 60, 470, x + i * 60, 680, { stroke: '#4a2f22', 'stroke-width': 6 }))
      for (let i = 1; i < 3; i++) b.push(ln(x, 470 + i * 70, x + 180, 470 + i * 70, { stroke: '#4a2f22', 'stroke-width': 6 }))
    }
    const lg2 = D.rg('lg', 0.5, 0.5, 0.5, [[0, '#9fe0cf', 0.55], [1, '#9fe0cf', 0]])
    for (const x of [965, 1295]) {
      b.push(ln(x, 360, x, 420, { stroke: C.line, 'stroke-width': 3 }))
      b.push(lantern({ x, y: 468, w: 62, h: 84, fill: '#7fb8a8', glow: lg2 }))
    }
    // 老枫树
    b.push(mapleTree({ x: 250, y: 800, s: 1.9, seed: 5, cols: LEAF_DAY, trunk: '#3f2b22', blobs: 24, spread: 150 }))
    b.push(path('M150,800 q-60,10 -90,40 M330,800 q50,10 80,36', { fill: 'none', stroke: C.line, 'stroke-width': 12, 'stroke-linecap': 'round' }))
    b.push(mapleTree({ x: 1800, y: 790, s: 1.1, seed: 21, cols: LEAF_DAY, trunk: '#3f2b22' }))
    b.push(leaves({ seed: 12, n: 34, x0: 0, y0: 780, x1: 1920, y1: 1060, size: 15, cols: LEAF_DAY, op: 0.9 }))
    b.push(leaves({ seed: 13, n: 8, x0: 200, y0: 120, x1: 1700, y1: 640, size: 13, cols: LEAF_DAY }))
    b.push(vignette(D, 'vg', '#2a1a10', 0.4))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'bg-luofeng-trail',
    assetType: 'background',
    name: '落枫山山道',
    description: '枫林夹道的山间石径，半塌的废弃驿亭立在一旁。',
    file: 'backgrounds/bg-luofeng-trail.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-luofeng',
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#c6d4d0'], [0.5, '#e9e0cc'], [1, '#f3ead8']]) }))
    b.push(ridge({ seed: 61, base: 590, amp: 340, n: 6, fill: '#bfcbc8' }))
    b.push(ridge({ seed: 67, base: 660, amp: 280, n: 5, fill: '#9caeaa' }))
    b.push(mist(D, 'm1', 520, 190, '#f3ead8', 0.8))
    // 山体坡面
    b.push(path('M-20,760 Q300,600 620,690 Q900,760 1180,640 Q1500,540 1940,700 L1940,1080 L-20,1080 Z', { fill: '#8fa08f', ...LS }))
    b.push(path('M-20,820 Q400,720 760,800 Q1200,900 1940,760 L1940,1080 L-20,1080 Z', { fill: '#74866f', ...LS }))
    // 山道
    const L = [[720, 1080], [680, 930], [820, 820], [930, 740], [940, 690]]
    const R = [[1040, 1080], [900, 930], [1000, 820], [1040, 740], [1010, 690]]
    b.push(path(ribbon(L, R), { fill: '#d9c9a6', ...LS }))
    b.push(mist(D, 'm2', 600, 150, '#f3ead8', 0.85))
    for (const [y, w] of [[900, 150], [840, 120], [780, 90], [725, 60]]) {
      const cx = y > 860 ? 800 : y > 760 ? 910 : 960
      b.push(ln(cx - w, y, cx + w, y, { stroke: C.line, 'stroke-width': 2, opacity: 0.45 }))
      b.push(ell(cx - w * 0.7, y + 6, w * 0.3, 6, { fill: '#6f8f63', opacity: 0.8 }))
    }
    // 废弃驿亭
    b.push(g([
      rect(1150, 560, 320, 30, { fill: '#a39479', ...LS }),
      rect(1176, 440, 20, 120, { fill: '#6b4a36', ...LS }),
      rect(1420, 470, 20, 90, { fill: '#6b4a36', ...LS }),
      poly([[1420, 470], [1432, 452], [1440, 474]], { fill: '#6b4a36', ...LS }),
      rect(1196, 500, 224, 12, { fill: '#6b4a36', ...LS }),
      path('M1150,400 L1330,400 Q1420,430 1500,420 L1470,452 L1330,452 L1330,440 L1290,452 L1150,452 Z', { fill: '#4a4f58', ...LS }),
      path('M1330,400 l26,22 l-30,6 l22,24', { fill: 'none', stroke: C.line, 'stroke-width': 3 }),
      ln(1400, 470, 1560, 590, { stroke: C.line, 'stroke-width': 10, 'stroke-linecap': 'round' }),
      ell(1500, 566, 46, 10, { fill: '#6f8f63', opacity: 0.85 }),
      ell(1250, 562, 60, 8, { fill: '#6f8f63', opacity: 0.8 }),
    ]))
    // 枫林
    b.push(mapleTree({ x: 220, y: 800, s: 1.7, seed: 31, cols: LEAF_DAY, blobs: 22, spread: 150 }))
    b.push(mapleTree({ x: 560, y: 740, s: 1.0, seed: 33, cols: LEAF_DAY }))
    b.push(mapleTree({ x: 1690, y: 740, s: 1.5, seed: 35, cols: LEAF_DAY, blobs: 20, spread: 140 }))
    b.push(mapleTree({ x: 1330, y: 700, s: 0.8, seed: 37, cols: LEAF_DAY }))
    b.push(mapleTree({ x: 820, y: 660, s: 0.6, seed: 39, cols: LEAF_DAY }))
    b.push(leaves({ seed: 14, n: 40, x0: 0, y0: 700, x1: 1920, y1: 1060, size: 15, cols: LEAF_DAY, op: 0.9 }))
    b.push(leaves({ seed: 15, n: 10, x0: 200, y0: 100, x1: 1700, y1: 620, size: 13, cols: LEAF_DAY }))
    b.push(vignette(D, 'vg', '#1f2a1c', 0.4))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'bg-luofeng-night',
    assetType: 'background',
    name: '落枫山夜景',
    description: '月色笼罩山影，薄雾在林间缓缓流动。',
    file: 'backgrounds/bg-luofeng-night.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-luofeng-night',
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#0c1120'], [0.55, '#1b2642'], [1, '#33425f']]) }))
    const sr = rng(91)
    for (let i = 0; i < 46; i++) b.push(circ(sr() * 1920, sr() * 420, 1.2 + sr() * 2, { fill: '#eef2ee', opacity: 0.4 + sr() * 0.5 }))
    b.push(circ(1380, 230, 210, { fill: D.rg('mg', 0.5, 0.5, 0.5, [[0, '#dfe6f2', 0.5], [1, '#dfe6f2', 0]]) }))
    b.push(circ(1380, 230, 84, { fill: '#f3ead8' }))
    b.push(circ(1352, 214, 16, { fill: '#d9d2c0', opacity: 0.6 }))
    b.push(circ(1404, 256, 22, { fill: '#d9d2c0', opacity: 0.5 }))
    b.push(ridge({ seed: 71, base: 560, amp: 330, n: 6, fill: '#232f4c' }))
    b.push(mist(D, 'm1', 470, 170, '#8fa2c4', 0.3))
    b.push(ridge({ seed: 73, base: 660, amp: 280, n: 5, fill: '#18213a' }))
    b.push(mist(D, 'm2', 600, 150, '#8fa2c4', 0.25))
    b.push(path('M-20,780 Q400,660 800,740 Q1300,830 1940,700 L1940,1080 L-20,1080 Z', { fill: '#111a2e', ...LS }))
    const L = [[700, 1080], [700, 940], [860, 850], [960, 762]]
    const R = [[1060, 1080], [900, 940], [1010, 850], [1040, 762]]
    b.push(path(ribbon(L, R), { fill: '#2b3856', ...LS }))
    b.push(mapleTree({ x: 230, y: 820, s: 1.7, seed: 41, cols: LEAF_NIGHT, trunk: '#0b0e18', blobs: 22, spread: 150 }))
    b.push(mapleTree({ x: 1700, y: 760, s: 1.5, seed: 43, cols: LEAF_NIGHT, trunk: '#0b0e18', blobs: 20, spread: 140 }))
    b.push(mapleTree({ x: 600, y: 760, s: 0.9, seed: 45, cols: LEAF_NIGHT, trunk: '#0b0e18' }))
    b.push(mapleTree({ x: 1340, y: 720, s: 0.8, seed: 47, cols: LEAF_NIGHT, trunk: '#0b0e18' }))
    b.push(mist(D, 'm3', 720, 130, '#8fa2c4', 0.22))
    b.push(leaves({ seed: 16, n: 12, x0: 100, y0: 760, x1: 1820, y1: 1040, size: 13, cols: ['#6a2b2b', '#7d3330'], op: 0.8 }))
    b.push(leaves({ seed: 17, n: 6, x0: 200, y0: 150, x1: 1700, y1: 640, size: 12, cols: ['#6a2b2b'], op: 0.7 }))
    b.push(vignette(D, 'vg', '#05070e', 0.6))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'bg-zhaixing-terrace',
    assetType: 'background',
    name: '摘星台',
    description: '夜色中的高台，台上是一间灰色屋檐的小琴室。',
    file: 'backgrounds/bg-zhaixing-terrace.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-zhaixing',
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#0b1022'], [0.5, '#182240'], [1, '#2c3a5c']]) }))
    const sr = rng(111)
    for (let i = 0; i < 50; i++) b.push(circ(sr() * 1920, sr() * 460, 1.2 + sr() * 2, { fill: '#eef2ee', opacity: 0.35 + sr() * 0.5 }))
    b.push(circ(420, 200, 190, { fill: D.rg('mg', 0.5, 0.5, 0.5, [[0, '#dfe6f2', 0.45], [1, '#dfe6f2', 0]]) }))
    b.push(circ(420, 200, 72, { fill: '#f3ead8' }))
    // 远处王城灯火
    b.push(ridge({ seed: 81, base: 860, amp: 150, n: 8, fill: '#141c33' }))
    const lr = rng(113)
    for (let i = 0; i < 46; i++) b.push(circ(60 + lr() * 1800, 800 + lr() * 150, 2 + lr() * 2.5, { fill: '#ffd98a', opacity: 0.45 + lr() * 0.45 }))
    b.push(mist(D, 'm1', 760, 150, '#3a4a70', 0.35))
    // 台下宫宇
    b.push(hall({ x: 1380, y: 900, w: 420, h: 120, roofH: 80, cols: 6, wall: '#2a2233', roofFill: '#1c2233', colFill: '#3a1f22', door: '#1a1420', base: 0.1 }))
    b.push(hall({ x: 1640, y: 980, w: 300, h: 100, roofH: 70, cols: 4, wall: '#2a2233', roofFill: '#1c2233', colFill: '#3a1f22', door: '#1a1420', base: 0.1 }))
    // 高台
    b.push(rect(380, 560, 1160, 520, { fill: D.lg('st', 0, 0, 0, 1, [[0, '#3d465e'], [1, '#161c2e']]), ...LS }))
    for (let r = 0; r < 6; r++) {
      const y = 610 + r * 80
      b.push(ln(380, y, 1540, y, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.4 }))
      for (let c = 0; c < 9; c++) b.push(ln(440 + c * 130 + (r % 2) * 65, y - 50, 440 + c * 130 + (r % 2) * 65, y, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.3 }))
    }
    b.push(rect(340, 528, 1240, 40, { fill: '#55607c', ...LS }))
    // 石阶
    b.push(poly([[760, 568], [940, 568], [1100, 1080], [640, 1080]], { fill: '#4a5470', ...LS }))
    for (let i = 1; i < 12; i++) {
      const y = 568 + i * 44
      const k = (y - 568) / 512
      b.push(ln(760 - 120 * k, y, 940 + 160 * k, y, { stroke: C.line, 'stroke-width': 2, opacity: 0.5 }))
    }
    // 栏杆
    for (let x = 360; x <= 1560; x += 80) b.push(rect(x - 7, 462, 14, 68, { fill: '#6a7692', ...LS }))
    b.push(rect(350, 458, 1220, 12, { fill: '#7a86a2', ...LS }))
    b.push(rect(350, 492, 1220, 8, { fill: '#6a7692', ...LS }))
    // 琴室
    b.push(g([
      rect(780, 300, 420, 230, { fill: '#3a4156', ...LS }),
      rect(800, 316, 380, 200, { fill: 'none', stroke: C.line, 'stroke-width': 2, opacity: 0.5 }),
      rect(816, 356, 96, 110, { fill: '#c9a25a', opacity: 0.5, ...LS }),
      rect(1088, 356, 96, 110, { fill: '#c9a25a', opacity: 0.5, ...LS }),
      rect(926, 350, 128, 180, { fill: '#15131c', ...LS }),
      poly([[926, 350], [986, 350], [972, 530], [926, 530]], { fill: '#4a3a30', ...LS }),
      poly([[1054, 372], [1054, 530], [1034, 530], [1040, 400]], { fill: '#4a3a30', ...LS }),
      roof(990, 196, 560, 110, { fill: '#69728a', tiles: 8 }),
      rect(780, 300, 420, 16, { fill: '#2a3044' }),
    ]))
    for (const x of [816, 1088]) {
      b.push(ln(x + 32, 356, x + 32, 466, { stroke: C.line, 'stroke-width': 4 }))
      b.push(ln(x + 64, 356, x + 64, 466, { stroke: C.line, 'stroke-width': 4 }))
      b.push(ln(x, 410, x + 96, 410, { stroke: C.line, 'stroke-width': 4 }))
    }
    b.push(leaves({ seed: 18, n: 16, x0: 200, y0: 540, x1: 1720, y1: 1000, size: 13, cols: ['#6a2b2b', '#7d3330'], op: 0.85 }))
    b.push(leaves({ seed: 19, n: 6, x0: 300, y0: 120, x1: 1600, y1: 520, size: 12, cols: ['#7d3330'], op: 0.8 }))
    b.push(vignette(D, 'vg', '#04060c', 0.6))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'bg-forbidden-gate',
    assetType: 'background',
    name: '禁地入口',
    description: '山壁深处沉睡的石门，藤蔓垂落，枫叶无声飘下。',
    file: 'backgrounds/bg-forbidden-gate.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-forbidden-gate',
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('bg', 0, 0, 0, 1, [[0, '#0f151d'], [0.6, '#1e2831'], [1, '#11171e']]) }))
    b.push(poly([[800, 0], [1120, 0], [1420, 1080], [500, 1080]], { fill: D.lg('shaft', 0, 0, 0, 1, [[0, '#cfe0d8', 0.3], [1, '#cfe0d8', 0.02]]) }))
    // 石门
    b.push(g([
      rect(580, 130, 760, 690, { fill: '#35414a', ...LS }),
      rect(630, 180, 660, 640, { fill: '#4b5963', ...LS }),
      ln(960, 180, 960, 820, { stroke: C.line, 'stroke-width': 5 }),
      circ(960, 470, 170, { fill: 'none', stroke: '#2a333a', 'stroke-width': 12 }),
      circ(960, 470, 118, { fill: 'none', stroke: '#2a333a', 'stroke-width': 7 }),
      circ(960, 470, 46, { fill: 'none', stroke: '#2a333a', 'stroke-width': 6 }),
      rect(580, 130, 760, 44, { fill: '#2c373f', ...LS }),
    ]))
    const br = rng(121)
    for (let r = 0; r < 5; r++) {
      for (let c = 0; c < 8; c++) {
        if (c === 3 || c === 4) continue
        b.push(rect(660 + c * 78, 240 + r * 112, 40, 40, { fill: '#3d4a53', ...LS, rx: 4 }))
      }
    }
    for (let i = 0; i < 7; i++) b.push(ell(660 + br() * 600, 760 + br() * 50, 40 + br() * 50, 10 + br() * 8, { fill: '#3f5a48', opacity: 0.6 }))
    // 两侧山壁
    b.push(path('M-20,0 L440,0 Q400,300 310,520 Q250,760 190,1080 L-20,1080 Z', { fill: '#222c33', ...LS }))
    b.push(path('M1940,0 L1480,0 Q1520,300 1610,520 Q1670,760 1730,1080 L1940,1080 Z', { fill: '#222c33', ...LS }))
    b.push(path('M-20,0 L220,0 Q200,260 130,460 Q90,700 60,1080 L-20,1080 Z', { fill: '#182028', ...LS }))
    b.push(path('M1940,0 L1700,0 Q1720,260 1790,460 Q1830,700 1860,1080 L1940,1080 Z', { fill: '#182028', ...LS }))
    // 藤蔓
    const vr = rng(101)
    for (let i = 0; i < 14; i++) {
      const x0 = 600 + vr() * 720
      const len = 180 + vr() * 430
      const sway = (vr() - 0.5) * 180
      const pts = [[x0, 120]]
      for (let k = 1; k <= 5; k++) pts.push([x0 + sway * (k / 5) + (vr() - 0.5) * 60, 120 + (len / 5) * k])
      b.push(path(smooth(pts), { fill: 'none', stroke: '#2f4a3a', 'stroke-width': 5, 'stroke-linecap': 'round' }))
      for (let k = 1; k < pts.length; k++) {
        const [px, py] = pts[k]
        const off = k % 2 ? 15 : -15
        b.push(ell(px + off, py, 17, 9, { fill: k % 2 ? '#3f5a48' : '#52705a', transform: `rotate(${k % 2 ? 25 : -25} ${f(px + off)} ${f(py)})` }))
      }
    }
    // 石阶与地面
    b.push(rect(0, 820, 1920, 260, { fill: D.lg('gnd', 0, 0, 0, 1, [[0, '#2a343a'], [1, '#11181d']]) }))
    b.push(rect(540, 820, 840, 32, { fill: '#3a464e', ...LS }))
    b.push(rect(470, 852, 980, 32, { fill: '#323d44', ...LS }))
    b.push(rect(400, 884, 1120, 32, { fill: '#2a343a', ...LS }))
    b.push(leaves({ seed: 20, n: 34, x0: 300, y0: 830, x1: 1620, y1: 1050, size: 14, cols: ['#8f3027', '#a34a35', '#6a2b2b'], op: 0.9 }))
    b.push(leaves({ seed: 21, n: 10, x0: 500, y0: 100, x1: 1420, y1: 760, size: 13, cols: ['#a34a35'], op: 0.85 }))
    b.push(vignette(D, 'vg', '#04070a', 0.65))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'bg-stone-chamber',
    assetType: 'background',
    name: '神秘石室',
    description: '尘封的石室，石台静立，只有一线微光自顶隙落下。',
    file: 'backgrounds/bg-stone-chamber.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-stone-chamber',
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('bg', 0, 0, 0, 1, [[0, '#101319'], [0.6, '#232830'], [1, '#0e1015']]) }))
    for (let r = 0; r < 7; r++) {
      const y = 110 + r * 104
      b.push(ln(0, y, 1920, y, { stroke: C.line, 'stroke-width': 2, opacity: 0.55 }))
      for (let c = 0; c < 10; c++) b.push(ln(60 + c * 200 + (r % 2) * 100, y - 104, 60 + c * 200 + (r % 2) * 100, y, { stroke: C.line, 'stroke-width': 2, opacity: 0.45 }))
    }
    b.push(path('M900,0 L960,60 L930,120 L990,190 L950,250', { fill: 'none', stroke: '#cfe0d8', 'stroke-width': 4, opacity: 0.5 }))
    b.push(poly([[880, 0], [1010, 0], [1240, 1080], [640, 1080]], { fill: D.lg('shaft', 0, 0, 0, 1, [[0, '#dbe8e0', 0.34], [1, '#dbe8e0', 0.03]]) }))
    // 地面
    b.push(rect(0, 790, 1920, 290, { fill: D.lg('floor', 0, 0, 0, 1, [[0, '#262b33'], [1, '#0d0f14']]) }))
    for (let i = -7; i <= 7; i++) b.push(ln(960 + i * 90, 790, 960 + i * 200, 1080, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.4 }))
    // 石台
    b.push(g([
      rect(520, 730, 880, 62, { fill: '#2c313a', ...LS }),
      rect(590, 580, 740, 150, { fill: '#3a404b', ...LS }),
      rect(560, 520, 800, 62, { fill: '#4d5561', ...LS }),
      rect(590, 536, 740, 30, { fill: 'none', stroke: C.line, 'stroke-width': 2, opacity: 0.5 }),
    ]))
    // 尘与蛛网
    b.push(path('M560,520 q120,-70 240,-6 q120,-60 240,0 q120,-64 240,6', { fill: 'none', stroke: '#8a9099', 'stroke-width': 2, opacity: 0.45 }))
    b.push(path('M560,520 l60,-90 M560,520 l110,-60 M560,520 l10,-110', { fill: 'none', stroke: '#8a9099', 'stroke-width': 1.5, opacity: 0.4 }))
    const dr = rng(131)
    for (let i = 0; i < 36; i++) b.push(circ(700 + dr() * 520, 120 + dr() * 420, 1.5 + dr() * 2, { fill: '#dbe8e0', opacity: 0.25 + dr() * 0.4 }))
    // 残罐
    b.push(g([
      path('M300,790 q-30,-90 20,-130 l40,0 q50,40 20,130 Z', { fill: '#3a3f48', ...LS }),
      path('M380,790 q-24,-60 10,-86 l30,0 q34,26 16,86 Z', { fill: '#31363e', ...LS }),
      path('M1560,790 q-26,-70 14,-100 l36,0 q40,30 18,100 Z', { fill: '#3a3f48', ...LS }),
    ]))
    // 垂根
    b.push(path('M240,0 q20,120 -10,220 M420,0 q-16,90 12,170 M1500,0 q18,110 -12,200 M1700,0 q-20,80 10,150', { fill: 'none', stroke: '#2f4a3a', 'stroke-width': 5, 'stroke-linecap': 'round' }))
    b.push(vignette(D, 'vg', '#030407', 0.7))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'bg-tingyu-courtyard',
    assetType: 'background',
    name: '听雨殿庭院',
    description: '宫墙之内，枫树之下，晒药的竹匾一字排开。',
    file: 'backgrounds/bg-tingyu-courtyard.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-tingyu',
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#cbd8d5'], [0.5, '#ece6d6'], [1, '#f3ead8']]) }))
    b.push(ridge({ seed: 95, base: 470, amp: 170, n: 7, fill: '#c3cfcc' }))
    b.push(mist(D, 'm1', 360, 150, '#f3ead8', 0.8))
    // 宫墙
    b.push(rect(0, 330, 1920, 450, { fill: D.lg('wall', 0, 0, 0, 1, [[0, '#a83b2d'], [1, '#872b21']]), ...LS }))
    b.push(rect(0, 296, 1920, 40, { fill: '#4a4f58', ...LS }))
    let tile = ''
    for (let x = 0; x < 1920; x += 40) tile += `M${x},336 q20,22 40,0 `
    b.push(path(tile, { fill: '#3a3f48', stroke: C.line, 'stroke-width': 1.5 }))
    b.push(rect(0, 750, 1920, 30, { fill: '#b9ab90', ...LS }))
    // 殿宇
    b.push(hall({ x: 1320, y: 780, w: 620, h: 330, roofH: 170, cols: 4, wall: '#e2d6bc', roofFill: '#3a3f48', colFill: '#8f2a22', door: '#5a2a22', base: 0.06 }))
    // 庭院地面
    b.push(rect(0, 780, 1920, 300, { fill: D.lg('gnd', 0, 0, 0, 1, [[0, '#cfc5b0'], [1, '#948a76']]) }))
    for (let i = 0; i < 6; i++) b.push(ln(0, 800 + i * 50, 1920, 800 + i * 50, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.25 }))
    for (let i = 0; i < 12; i++) b.push(ln(60 + i * 160, 780, 0 + i * 190, 1080, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.2 }))
    // 晒药竹匾
    const tray = (x, y, seed) => {
      const r = rng(seed)
      const parts = [ln(x - 80, y + 8, x - 104, 800, { stroke: '#6b4c3a', 'stroke-width': 8, 'stroke-linecap': 'round' }), ln(x + 80, y + 8, x + 104, 800, { stroke: '#6b4c3a', 'stroke-width': 8, 'stroke-linecap': 'round' })]
      parts.push(ell(x, y, 116, 34, { fill: '#c9b07a', ...LS }))
      parts.push(ell(x, y - 4, 98, 24, { fill: '#b39a66' }))
      const cols = ['#7f9a6a', '#93a878', '#b08d57', '#c9b07a', '#6f8a5c']
      for (let i = 0; i < 22; i++) {
        const a = r() * Math.PI * 2
        const d = Math.sqrt(r())
        parts.push(ell(x + Math.cos(a) * d * 86, y - 4 + Math.sin(a) * d * 18, 9, 5, { fill: cols[i % cols.length], transform: `rotate(${f(r() * 180)} ${f(x + Math.cos(a) * d * 86)} ${f(y - 4 + Math.sin(a) * d * 18)})` }))
      }
      return g(parts)
    }
    b.push(tray(700, 640, 141))
    b.push(tray(960, 610, 143))
    b.push(tray(1220, 640, 145))
    // 药臼
    b.push(g([
      rect(1020, 706, 150, 14, { fill: '#8a6244', ...LS }),
      rect(1034, 720, 12, 62, { fill: '#6b4c3a', ...LS }),
      rect(1144, 720, 12, 62, { fill: '#6b4c3a', ...LS }),
      path('M1066,706 q-6,-44 28,-44 q34,0 28,44 Z', { fill: '#8b9094', ...LS }),
      ln(1100, 668, 1128, 620, { stroke: C.line, 'stroke-width': 9, 'stroke-linecap': 'round' }),
    ]))
    // 枫树
    b.push(mapleTree({ x: 300, y: 800, s: 1.8, seed: 55, cols: LEAF_DAY, blobs: 24, spread: 150 }))
    b.push(leaves({ seed: 22, n: 30, x0: 0, y0: 790, x1: 1920, y1: 1060, size: 14, cols: LEAF_DAY, op: 0.9 }))
    b.push(leaves({ seed: 23, n: 8, x0: 200, y0: 120, x1: 1300, y1: 640, size: 13, cols: LEAF_DAY }))
    b.push(vignette(D, 'vg', '#2a1a14', 0.35))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

/* ================================================================ 道具与线索 */
const taper = (pts, w0, w1) => {
  const L = []
  const R = []
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)]
    const c = pts[Math.min(pts.length - 1, i + 1)]
    let nx = -(c[1] - a[1])
    let ny = c[0] - a[0]
    const len = Math.hypot(nx, ny) || 1
    nx /= len
    ny /= len
    const w = (w0 + (w1 - w0) * (i / (pts.length - 1))) / 2
    L.push([pts[i][0] + nx * w, pts[i][1] + ny * w])
    R.push([pts[i][0] - nx * w, pts[i][1] - ny * w])
  }
  return `${smooth(L)} ${smooth(R.reverse()).replace('M', 'L')} Z`
}
const spiral = (cx, cy, r0, r1, a0, turns, n = 36, dir = 1) => {
  const pts = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const a = a0 + dir * t * turns * Math.PI * 2
    const r = r0 + (r1 - r0) * t
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
  return pts
}
const paperDisc = (D, r = 440) => [
  circ(512, 512, r, { fill: D.rg('pd', 0.5, 0.45, 0.6, [[0, '#f9f2e2'], [1, '#e9dbbf']]), stroke: C.gold, 'stroke-width': 4 }),
  circ(512, 512, r - 18, { fill: 'none', stroke: C.gold, 'stroke-width': 1.5, opacity: 0.6 }),
]
/** 把折线细分并加入起伏，用于黑气、藤蔓等有机线条 */
const wavy = (pts, amp = 30, waves = 2) => {
  const out = []
  const n = (pts.length - 1) * 4
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const seg = Math.min(pts.length - 2, Math.floor(t * (pts.length - 1)))
    const lt = t * (pts.length - 1) - seg
    const a = pts[seg]
    const c = pts[seg + 1]
    const dx = c[0] - a[0]
    const dy = c[1] - a[1]
    const len = Math.hypot(dx, dy) || 1
    const k = Math.sin(t * Math.PI * 2 * waves) * amp * Math.sin(t * Math.PI)
    out.push([a[0] + dx * lt - (dy / len) * k, a[1] + dy * lt + (dx / len) * k])
  }
  return out
}

reg(
  {
    assetId: 'item-guqin',
    assetType: 'item',
    name: '古琴',
    description: '七弦十三徽的长条古琴，岳山、龙龈、雁足俱全。',
    file: 'items/item-guqin.svg',
    width: 1024,
    height: 1024,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(paperDisc(D).join(''))
    b.push(ell(512, 690, 410, 28, { fill: '#2a1f1c', opacity: 0.16 }))
    const top = 'M110,470 Q110,452 130,452 L880,436 Q902,436 902,458 L902,556 Q902,578 880,578 L130,566 Q110,566 110,548 Z'
    const q = [
      path('M110,500 Q110,482 130,482 L880,466 Q902,466 902,488 L902,586 Q902,608 880,608 L130,596 Q110,596 110,578 Z', { fill: '#14100f', ...LS }),
      path(top, { fill: D.lg('top', 0, 0, 0, 1, [[0, '#4a3228'], [1, '#2a1c18']]), ...LS }),
      path('M200,470 q60,40 20,90 M420,452 q40,50 10,104 M640,446 q50,46 16,116', { fill: 'none', stroke: '#17171b', 'stroke-width': 1.5, opacity: 0.45 }),
      rect(812, 444, 20, 126, { fill: '#6d3a26', ...LS }),
      rect(838, 446, 12, 122, { fill: '#3a241c', ...LS }),
      rect(166, 460, 14, 98, { fill: '#6d3a26', ...LS }),
      path('M316,596 l8,34 h22 l8,-34 Z', { fill: C.gold, ...LS }),
      path('M620,602 l8,34 h22 l8,-34 Z', { fill: C.gold, ...LS }),
    ]
    for (let i = 0; i < 7; i++) q.push(rect(776 + i * 9, 598, 6, 24, { fill: '#6d3a26', rx: 2 }))
    const hui = [1 / 8, 1 / 6, 1 / 5, 1 / 4, 1 / 3, 2 / 5, 1 / 2, 3 / 5, 2 / 3, 3 / 4, 4 / 5, 5 / 6, 7 / 8]
    hui.forEach((t, i) => {
      const x = 818 - t * 644
      const y = 470 - t * 12
      q.push(circ(x, y, i === 6 ? 9 : i === 0 || i === 12 ? 4 : 6, { fill: '#eef2ee', stroke: C.line, 'stroke-width': 1.5 }))
    })
    for (let i = 0; i < 7; i++) q.push(ln(818, 488 + i * 11, 172, 474 + i * 11, { stroke: '#e6dcc6', 'stroke-width': 1.8 }))
    q.push(path('M110,510 q-30,40 -24,90 q-4,30 -20,50', { fill: 'none', stroke: C.maple, 'stroke-width': 5, 'stroke-linecap': 'round' }))
    q.push(path('M66,650 l-14,44 h28 Z', { fill: C.maple, ...LS }))
    b.push(g(q, { transform: 'translate(26 0) rotate(-9 512 512)' }))
    return doc(1024, 1024, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'item-konghou',
    assetType: 'item',
    name: '箜篌',
    description: '竖琴形、曲颈多弦的箜篌，颈端饰凤首。',
    file: 'items/item-konghou.svg',
    width: 1024,
    height: 1024,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(paperDisc(D).join(''))
    b.push(ell(512, 930, 300, 22, { fill: '#2a1f1c', opacity: 0.16 }))
    b.push(g([
      path('M220,900 L520,900 L560,950 L180,950 Z', { fill: '#4a2f22', ...LS }),
      rect(200, 876, 340, 28, { fill: '#6d3a26', ...LS }),
      path('M226,928 q20,-18 40,0 q20,-18 40,0 q20,-18 40,0 q20,-18 40,0 q20,-18 40,0', { fill: 'none', stroke: C.gold, 'stroke-width': 3 }),
    ]))
    // 音箱
    b.push(path('M250,876 Q272,560 330,252 L420,264 Q372,560 356,876 Z', { fill: D.lg('sb', 0, 0, 1, 0, [[0, '#5a2a22'], [1, '#84362a']]), ...LS }))
    b.push(path('M356,876 Q372,560 420,264 L448,272 Q404,560 394,876 Z', { fill: '#c9b07a', ...LS }))
    // 曲颈
    b.push(path('M330,252 Q380,116 560,126 Q742,138 836,300 L802,332 Q722,200 560,188 Q430,182 420,264 Z', { fill: D.lg('nk', 0, 0, 1, 0, [[0, '#4a2f22'], [1, '#6d3a26']]), ...LS }))
    b.push(path('M356,214 Q420,140 560,148 Q700,158 790,270', { fill: 'none', stroke: C.gold, 'stroke-width': 4, opacity: 0.85 }))
    // 弦
    for (let i = 0; i < 15; i++) {
      const t = i / 14
      const nx = 432 + t * 356
      const ny = 198 + 150 * t * t - 16 * t
      const sx = 424 - t * 32
      const sy = 296 + t * 566
      b.push(ln(nx, ny, sx, sy, { stroke: '#e6dcc6', 'stroke-width': 1.8 }))
      b.push(circ(nx, ny, 5, { fill: C.gold, stroke: C.line, 'stroke-width': 1.5 }))
    }
    // 凤首
    b.push(g([
      path('M836,292 q-34,-52 -86,-58', { fill: 'none', stroke: C.gold, 'stroke-width': 9, 'stroke-linecap': 'round' }),
      path('M846,288 q-10,-64 -60,-86', { fill: 'none', stroke: C.gold, 'stroke-width': 9, 'stroke-linecap': 'round' }),
      path('M856,290 q12,-52 36,-72', { fill: 'none', stroke: C.gold, 'stroke-width': 9, 'stroke-linecap': 'round' }),
      circ(750, 234, 9, { fill: C.maple }), circ(786, 202, 9, { fill: C.maple }), circ(892, 218, 9, { fill: C.maple }),
      ell(848, 314, 36, 30, { fill: C.gold, ...LS }),
      poly([[876,310],[916,326],[876,338]], { fill: '#8f7446', ...LS }),
      circ(856, 308, 6, { fill: C.line }),
      circ(840, 322, 7, { fill: C.maple }),
    ]))
    return doc(1024, 1024, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'item-ancient-book',
    assetType: 'item',
    name: '古籍',
    description: '线装的泛黄古籍，题签空白，书页微卷。',
    file: 'items/item-ancient-book.svg',
    width: 1024,
    height: 1024,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(paperDisc(D).join(''))
    b.push(ell(520, 800, 330, 26, { fill: '#2a1f1c', opacity: 0.16 }))
    const q = [
      poly([[250,330],[760,290],[820,610],[310,660]], { fill: D.lg('cv', 0, 0, 1, 1, [[0, '#35505f'], [1, '#22363f']]), ...LS }),
      poly([[310,660],[820,610],[820,700],[310,754]], { fill: '#e9dcbc', ...LS }),
      poly([[250,330],[310,660],[310,754],[250,420]], { fill: '#d6c6a0', ...LS }),
      poly([[336,372],[440,362],[460,486],[356,498]], { fill: '#f3ead8', ...LS }),
      poly([[346,384],[430,376],[446,474],[362,484]], { fill: 'none', stroke: C.line, 'stroke-width': 1.5, opacity: 0.6 }),
      ln(724, 300, 782, 612, { stroke: '#e6dcc6', 'stroke-width': 3 }),
      path('M540,700 q10,60 -14,110 l26,6 q22,-56 14,-120 Z', { fill: C.maple, ...LS }),
    ]
    for (let i = 1; i < 6; i++) q.push(ln(316, 660 + i * 15, 814, 611 + i * 15, { stroke: C.line, 'stroke-width': 1.2, opacity: 0.4 }))
    for (let i = 0; i < 5; i++) {
      const t = i / 4
      const x = 724 + 58 * t
      const y = 300 + 312 * t
      q.push(ln(x, y, x + 40, y - 3, { stroke: '#e6dcc6', 'stroke-width': 3 }))
      q.push(circ(x, y, 4, { fill: C.line }))
    }
    b.push(g(q, { transform: 'rotate(-4 512 512)' }))
    return doc(1024, 1024, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'item-key-letter',
    assetType: 'item',
    name: '关键书信',
    description: '没有署名的信封，夹着一片干枯的枫叶。',
    file: 'items/item-key-letter.svg',
    width: 1024,
    height: 1024,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(paperDisc(D).join(''))
    b.push(ell(500, 720, 330, 24, { fill: '#2a1f1c', opacity: 0.14 }))
    b.push(g([
      rect(170, 360, 560, 360, { fill: '#f6eeda', ...LS }),
      poly([[170,360],[450,560],[730,360]], { fill: '#e9dcbc', ...LS }),
      ln(170, 720, 380, 540, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.35 }),
      ln(730, 720, 520, 540, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.35 }),
      circ(450, 556, 30, { fill: C.maple, ...LS }),
      circ(450, 556, 16, { fill: 'none', stroke: '#7d2119', 'stroke-width': 3 }),
    ], { transform: 'rotate(-7 450 540)' }))
    // 干枯枫叶
    b.push(g([
      path(LEAF_D, { fill: D.lg('dl', 0, 0, 1, 1, [[0, '#8a3f2c'], [1, '#5a261c']]), stroke: C.line, 'stroke-width': 0.012 }),
      path('M0,0 L0,-0.86 M0,0 L0.55,-0.6 M0,0 L0.88,-0.05 M0,0 L0.6,0.5 M0,0 L0.1,0.82 M0,0 L-0.55,-0.6 M0,0 L-0.88,-0.05 M0,0 L-0.6,0.5 M0,0 L-0.1,0.82', { fill: 'none', stroke: '#3a1a14', 'stroke-width': 0.014, opacity: 0.7, 'stroke-linecap': 'round' }),
      path('M0,0.3 q-0.03,0.3 -0.14,0.52', { fill: 'none', stroke: '#3a1a14', 'stroke-width': 0.035, 'stroke-linecap': 'round' }),
      circ(0.25, -0.2, 0.05, { fill: '#f3ead8', opacity: 0.85 }), circ(-0.3, 0.15, 0.035, { fill: '#f3ead8', opacity: 0.85 }),
    ], { transform: 'translate(690 700) rotate(24) scale(170)' }))
    return doc(1024, 1024, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'clue-half-maple-leaf',
    assetType: 'clue',
    name: '半片枫叶',
    description: '暗红色的半片枫叶，只有一边完整。',
    file: 'clues/clue-half-maple-leaf.svg',
    width: 1024,
    height: 1024,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(paperDisc(D).join(''))
    b.push(ell(520, 800, 240, 20, { fill: '#2a1f1c', opacity: 0.14 }))
    b.push(circ(512, 512, 330, { fill: 'none', stroke: C.line, 'stroke-width': 2, opacity: 0.25 }))
    b.push(g([
      path(HALF_LEAF_D, { transform: 'translate(400 470) scale(330)', fill: D.lg('hl', 0, 0, 1, 1, [[0, '#9c2a22'], [1, '#5e1612']]), stroke: C.line, 'stroke-width': 0.008 }),
      path('M400,470 l0,-300 M400,470 l190,-220 M400,470 l300,-16 M400,470 l170,60 M400,470 l210,190 M400,470 l70,270', { fill: 'none', stroke: '#3a1210', 'stroke-width': 4, opacity: 0.65, 'stroke-linecap': 'round' }),
      path('M400,470 q-4,90 -40,170', { fill: 'none', stroke: '#3a1210', 'stroke-width': 9, 'stroke-linecap': 'round' }),
    ]))
    return doc(1024, 1024, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'clue-lingxi-trace',
    assetType: 'clue',
    name: '灵息痕迹',
    description: '青白灵光与一缕黑气交缠不散。',
    file: 'clues/clue-lingxi-trace.svg',
    width: 1024,
    height: 1024,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(paperDisc(D).join(''))
    b.push(circ(512, 512, 300, { fill: D.rg('gl', 0.5, 0.5, 0.5, [[0, '#a8d5cf', 0.55], [1, '#a8d5cf', 0]]) }))
    const sp = spiral(512, 512, 36, 330, 0, 1.35, 40, 1)
    const bq = spiral(512, 512, 36, 330, Math.PI, 1.35, 40, -1)
    b.push(path(taper(sp, 96, 8), { fill: D.lg('sp', 0, 0, 1, 1, [[0, '#eef2ee'], [1, '#7fb8a8']]), stroke: '#4f8f80', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }))
    b.push(path(taper(bq, 90, 8), { fill: '#17171b', stroke: '#3a2a44', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }))
    const r = rng(151)
    for (let i = 0; i < 14; i++) {
      const p = sp[4 + Math.floor(r() * 34)]
      b.push(circ(p[0] + (r() - 0.5) * 80, p[1] + (r() - 0.5) * 80, 4 + r() * 6, { fill: '#eef2ee', opacity: 0.85, stroke: '#7fb8a8', 'stroke-width': 1.5 }))
    }
    for (let i = 0; i < 10; i++) {
      const p = bq[6 + Math.floor(r() * 32)]
      b.push(circ(p[0] + (r() - 0.5) * 70, p[1] + (r() - 0.5) * 70, 4 + r() * 5, { fill: '#17171b', opacity: 0.7 }))
    }
    return doc(1024, 1024, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'clue-mystery-mark',
    assetType: 'clue',
    name: '神秘印记',
    description: '含义不明的半叶形符纹。',
    file: 'clues/clue-mystery-mark.svg',
    width: 1024,
    height: 1024,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(paperDisc(D).join(''))
    b.push(circ(512, 512, 330, { fill: 'none', stroke: '#8f231c', 'stroke-width': 14, 'stroke-dasharray': '620 60 300 40' }))
    b.push(circ(512, 512, 286, { fill: 'none', stroke: '#8f231c', 'stroke-width': 3, opacity: 0.7 }))
    b.push(path(HALF_LEAF_D, { transform: 'translate(440 500) scale(230)', fill: D.lg('mk', 0, 0, 1, 1, [[0, '#9c2a22'], [1, '#6d1a17']]), stroke: C.line, 'stroke-width': 0.01 }))
    b.push(path('M440,500 l0,-200 M440,500 l130,-150 M440,500 l200,-10 M440,500 l120,40', { fill: 'none', stroke: C.paper, 'stroke-width': 4, opacity: 0.7, 'stroke-linecap': 'round' }))
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      const x1 = 512 + Math.cos(a) * 350
      const y1 = 512 + Math.sin(a) * 350
      const x2 = 512 + Math.cos(a) * 384
      const y2 = 512 + Math.sin(a) * 384
      if (i % 3 === 0) b.push(ln(x1, y1, x2, y2, { stroke: '#8f231c', 'stroke-width': 8, 'stroke-linecap': 'round' }))
    }
    b.push(circ(440, 500, 20, { fill: C.paper, stroke: '#8f231c', 'stroke-width': 6 }))
    return doc(1024, 1024, D.out(), b.join(''))
  })(),
)

/* ================================================================ 插画 */
const miniFigure = ({ x, y, s = 1, robe = '#17171b', trim = C.gold, hair = '#17171b', skin = '#f0d9c4', belt = C.gold, back = false }) =>
  g([
    path(`M${f(x - 46 * s)},${f(y - 250 * s)} Q${f(x)},${f(y - 272 * s)} ${f(x + 46 * s)},${f(y - 250 * s)} L${f(x + 80 * s)},${f(y)} L${f(x - 80 * s)},${f(y)} Z`, { fill: robe, ...LS }),
    path(`M${f(x - 46 * s)},${f(y - 250 * s)} L${f(x - 100 * s)},${f(y - 118 * s)} L${f(x - 62 * s)},${f(y - 96 * s)} L${f(x - 30 * s)},${f(y - 180 * s)} Z`, { fill: robe, ...LS }),
    path(`M${f(x + 46 * s)},${f(y - 250 * s)} L${f(x + 100 * s)},${f(y - 118 * s)} L${f(x + 62 * s)},${f(y - 96 * s)} L${f(x + 30 * s)},${f(y - 180 * s)} Z`, { fill: robe, ...LS }),
    rect(x - 46 * s, y - 152 * s, 92 * s, 16 * s, { fill: belt, ...LS }),
    back ? '' : path(`M${f(x - 20 * s)},${f(y - 262 * s)} L${f(x)},${f(y - 208 * s)} L${f(x + 20 * s)},${f(y - 262 * s)}`, { fill: 'none', stroke: trim, 'stroke-width': f(4 * s) }),
    rect(x - 12 * s, y - 284 * s, 24 * s, 28 * s, { fill: back ? hair : skin, ...LS }),
    ell(x, y - 312 * s, 34 * s, 40 * s, { fill: back ? hair : skin, ...LS }),
    path(`M${f(x - 37 * s)},${f(y - 314 * s)} Q${f(x - 40 * s)},${f(y - 364 * s)} ${f(x)},${f(y - 362 * s)} Q${f(x + 40 * s)},${f(y - 364 * s)} ${f(x + 37 * s)},${f(y - 314 * s)} Q${f(x + 20 * s)},${f(y - 342 * s)} ${f(x)},${f(y - 340 * s)} Q${f(x - 20 * s)},${f(y - 342 * s)} ${f(x - 37 * s)},${f(y - 314 * s)} Z`, { fill: hair, ...LS }),
    ell(x, y - 368 * s, 14 * s, 16 * s, { fill: hair, ...LS }),
    rect(x - 13 * s, y - 364 * s, 26 * s, 8 * s, { fill: trim, ...LS }),
  ])

/** 伏击者：只有模糊黑影，不画五官 */
const shadowFigure = ({ x, y, s = 1, op = 0.9 }) => {
  const parts = []
  for (let k = 0; k < 3; k++) {
    const e = (2 - k) * 12 * s
    parts.push(
      path(
        `M${f(x - 56 * s - e)},${f(y)} L${f(x - 72 * s - e)},${f(y - 190 * s)} Q${f(x - 68 * s - e)},${f(y - 240 * s)} ${f(x - 30 * s)},${f(y - 252 * s)} Q${f(x - 46 * s - e)},${f(y - 304 * s - e)} ${f(x)},${f(y - 308 * s - e)} Q${f(x + 46 * s + e)},${f(y - 304 * s - e)} ${f(x + 30 * s)},${f(y - 252 * s)} Q${f(x + 68 * s + e)},${f(y - 240 * s)} ${f(x + 72 * s + e)},${f(y - 190 * s)} L${f(x + 56 * s + e)},${f(y)} Z`,
        { fill: '#070910', opacity: f(op * (0.26 + k * 0.3)) },
      ),
    )
  }
  return g(parts)
}

reg(
  {
    assetId: 'ill-wusheng-panorama',
    assetType: 'illustration',
    name: '无声之城全景',
    description: '俯瞰无声之城，屋宇层层叠叠，不见炊烟人声。',
    file: 'illustrations/ill-wusheng-panorama.svg',
    width: 1920,
    height: 1080,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#a7b2b4'], [0.4, '#d0d2c9'], [1, '#e6e0d2']]) }))
    b.push(ridge({ seed: 131, base: 330, amp: 170, n: 8, fill: '#bcc5c5' }))
    b.push(mist(D, 'm1', 230, 160, '#e6e0d2', 0.85))
    b.push(hall({ x: 830, y: 330, w: 260, h: 66, roofH: 48, cols: 6, wall: '#b9a48a', roofFill: '#5a606a' }))
    const rows = [
      { y: 410, s: 0.42, roof: '#6f757d', wall: '#c9c2b2' },
      { y: 480, s: 0.56, roof: '#5d636c', wall: '#c4bca9' },
      { y: 570, s: 0.74, roof: '#4c525b', wall: '#beb5a0' },
      { y: 690, s: 0.98, roof: '#3e444d', wall: '#b7ad96' },
      { y: 850, s: 1.3, roof: '#30353d', wall: '#aea38b' },
      { y: 1090, s: 1.75, roof: '#262a31', wall: '#a39880' },
    ]
    const r = rng(171)
    rows.forEach((row, ri) => {
      const out = []
      const w = 210 * row.s
      const h = 78 * row.s
      const step = w * 1.24
      for (let x = -60 + (ri % 2) * step * 0.5; x < 1980; x += step) {
        const jx = x + (r() - 0.5) * step * 0.2
        const jy = row.y + (r() - 0.5) * 16 * row.s
        if (Math.abs(jx + w / 2 - 960) < w * 0.42 && ri > 0) continue
        out.push(rect(jx, jy - h, w, h, { fill: row.wall, ...LS }))
        out.push(rect(jx + w * 0.4, jy - h * 0.7, w * 0.2, h * 0.7, { fill: '#4a3a32' }))
        out.push(roof(jx + w / 2, jy - h - 44 * row.s, w * 1.16, 44 * row.s, { fill: row.roof, line: ri < 4 }))
      }
      b.push(g(out))
      if (ri < 5) b.push(mist(D, 'mrow' + ri, row.y - 30, 70, '#e6e0d2', 0.45))
    })
    b.push(poly([[900, 330], [1020, 330], [1080, 1080], [840, 1080]], { fill: '#b5b2a6', opacity: 0.75 }))
    b.push(mapleTree({ x: 300, y: 700, s: 0.7, seed: 61, cols: ['#8f3027', '#a34a35', '#7a2a22'] }))
    b.push(mapleTree({ x: 1620, y: 720, s: 0.8, seed: 63, cols: ['#8f3027', '#a34a35', '#7a2a22'] }))
    b.push(mapleTree({ x: 1260, y: 520, s: 0.45, seed: 65, cols: ['#9a4a3a', '#b0604a'] }))
    b.push(mapleTree({ x: 640, y: 500, s: 0.42, seed: 67, cols: ['#9a4a3a', '#b0604a'] }))
    b.push(vignette(D, 'vg', '#1a1c22', 0.5))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'ill-luofeng-ambush',
    assetType: 'illustration',
    name: '落枫山伏击',
    description: '夜色林间，玄衣青年持剑而立，六道黑影自四面合围。',
    file: 'illustrations/ill-luofeng-ambush.svg',
    width: 1920,
    height: 1080,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#0a0f1e'], [0.55, '#18213c'], [1, '#2b3654']]) }))
    b.push(circ(1500, 170, 150, { fill: D.rg('mg', 0.5, 0.5, 0.5, [[0, '#cfd8ea', 0.35], [1, '#cfd8ea', 0]]) }))
    b.push(circ(1500, 170, 60, { fill: '#e6e9f0', opacity: 0.85 }))
    b.push(path('M1180,190 q120,-50 240,-10 q120,30 260,-20 q-40,50 -200,50 q-160,10 -300,-20 Z', { fill: '#1a2238', opacity: 0.8 }))
    b.push(ridge({ seed: 141, base: 560, amp: 300, n: 6, fill: '#1d2744' }))
    b.push(mist(D, 'm1', 480, 170, '#8fa2c4', 0.28))
    b.push(ridge({ seed: 143, base: 680, amp: 240, n: 5, fill: '#141b31' }))
    b.push(path('M-20,760 Q500,680 960,720 Q1400,760 1940,700 L1940,1080 L-20,1080 Z', { fill: '#0e1424', ...LS }))
    b.push(mapleTree({ x: 150, y: 780, s: 1.7, seed: 71, cols: LEAF_NIGHT, trunk: '#070910', blobs: 22, spread: 150 }))
    b.push(mapleTree({ x: 1790, y: 770, s: 1.6, seed: 73, cols: LEAF_NIGHT, trunk: '#070910', blobs: 22, spread: 150 }))
    b.push(mist(D, 'm2', 690, 120, '#8fa2c4', 0.22))
    // 幻阵微光
    b.push(ell(960, 742, 560, 96, { fill: 'none', stroke: '#7fb8a8', 'stroke-width': 3, 'stroke-dasharray': '40 26', opacity: 0.45 }))
    b.push(ell(960, 742, 430, 72, { fill: 'none', stroke: '#7fb8a8', 'stroke-width': 2, 'stroke-dasharray': '20 18', opacity: 0.35 }))
    // 六道黑影
    const shadows = [[330, 770, 1.25], [600, 720, 1.05], [840, 690, 0.85], [1090, 690, 0.85], [1330, 720, 1.05], [1600, 770, 1.25]]
    for (const [x, y, s] of shadows) {
      b.push(shadowFigure({ x, y, s }))
      const dir = x < 960 ? 1 : -1
      b.push(ln(x + dir * 40 * s, y - 120 * s, x + dir * 130 * s, y - 210 * s, { stroke: '#04050a', 'stroke-width': f(7 * s), 'stroke-linecap': 'round' }))
      b.push(ln(x + dir * 96 * s, y - 176 * s, x + dir * 130 * s, y - 210 * s, { stroke: '#aeb8c8', 'stroke-width': f(2 * s), 'stroke-linecap': 'round', opacity: 0.5 }))
    }
    // 玄衣青年
    b.push(miniFigure({ x: 960, y: 744, s: 1.3 }))
    b.push(g([
      poly([[1088, 600], [1250, 470], [1262, 482], [1102, 614]], { fill: '#d5dbe0', ...LS }),
      rect(1068, 592, 46, 12, { fill: C.gold, ...LS, transform: 'rotate(-45 1091 598)' }),
      ln(1082, 606, 1056, 632, { stroke: C.line, 'stroke-width': 8, 'stroke-linecap': 'round' }),
    ]))
    b.push(leaves({ seed: 24, n: 14, x0: 100, y0: 780, x1: 1820, y1: 1040, size: 13, cols: ['#6a2b2b', '#7d3330'], op: 0.8 }))
    b.push(leaves({ seed: 25, n: 8, x0: 200, y0: 140, x1: 1700, y1: 600, size: 12, cols: ['#7d3330'], op: 0.75 }))
    b.push(vignette(D, 'vg', '#03050a', 0.65))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'ill-black-qi',
    assetType: 'illustration',
    name: '黑气侵体',
    description: '黑气循经脉缠向心口，抽象示意。',
    file: 'illustrations/ill-black-qi.svg',
    width: 1920,
    height: 1080,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('bg', 0, 0, 0, 1, [[0, '#0b1020'], [0.5, '#17243c'], [1, '#0a0e18']]) }))
    b.push(circ(960, 600, 520, { fill: D.rg('rg', 0.5, 0.5, 0.5, [[0, '#b93226', 0.4], [1, '#b93226', 0]]) }))
    // 剪纸式半身像
    b.push(g([
      path('M560,1080 L560,600 Q580,440 820,380 L1100,380 Q1340,440 1360,600 L1360,1080 Z', { fill: '#efe6d2', ...LS }),
      path('M560,600 Q500,760 480,1080 L560,1080 Z', { fill: '#ddd0b6', ...LS }),
      path('M1360,600 Q1420,760 1440,1080 L1360,1080 Z', { fill: '#ddd0b6', ...LS }),
      poly([[820,380],[960,580],[1100,380],[1040,368],[960,480],[880,368]], { fill: '#d2c4a6', ...LS }),
      rect(912, 300, 96, 90, { fill: '#f0dcc6', ...LS }),
      ell(960, 210, 92, 108, { fill: '#f0dcc6', ...LS }),
      path('M866,220 Q856,90 960,92 Q1064,90 1054,220 Q1030,150 960,146 Q890,150 866,220 Z', { fill: '#17171b', ...LS }),
      ell(960, 88, 30, 30, { fill: '#17171b', ...LS }),
      rect(936, 92, 48, 12, { fill: C.gold, ...LS }),
      path('M905,216 q16,6 32,0 M983,216 q16,6 32,0', { fill: 'none', stroke: C.line, 'stroke-width': 3, 'stroke-linecap': 'round' }),
      path('M944,268 l32,0', { fill: 'none', stroke: C.line, 'stroke-width': 3, 'stroke-linecap': 'round' }),
    ]))
    // 经脉
    const mer = [
      'M960,580 L960,380', 'M960,580 Q860,500 700,440', 'M960,580 Q1060,500 1220,440', 'M960,580 Q840,640 700,720 Q620,780 560,880',
      'M960,580 Q1080,640 1220,720 Q1300,780 1360,880', 'M960,580 L960,1080', 'M860,520 Q800,470 760,380', 'M1060,520 Q1120,470 1160,380',
      'M700,720 Q640,700 570,720', 'M1220,720 Q1280,700 1350,720', 'M820,660 Q780,780 800,940', 'M1100,660 Q1140,780 1120,940',
    ]
    for (const d of mer) b.push(path(d, { fill: 'none', stroke: '#a83228', 'stroke-width': 5, 'stroke-linecap': 'round', opacity: 0.85 }))
    for (const [x, y] of [[960, 580], [960, 420], [700, 440], [1220, 440], [700, 720], [1220, 720], [960, 820], [560, 880], [1360, 880], [800, 940], [1120, 940]]) {
      b.push(circ(x, y, 11, { fill: '#f3ead8', stroke: C.gold, 'stroke-width': 4 }))
    }
    // 黑气：自四方缠向心口
    const arms = [
      wavy([[180, 110], [480, 250], [700, 420], [860, 520], [948, 580]], 46, 1.5),
      wavy([[1740, 150], [1440, 300], [1220, 440], [1060, 540], [972, 580]], 46, 1.5),
      wavy([[150, 900], [480, 830], [700, 750], [880, 670], [950, 600]], 40, 1.5),
      wavy([[1770, 880], [1440, 810], [1240, 730], [1050, 660], [970, 600]], 40, 1.5),
      spiral(960, 590, 22, 130, 0.6, 0.8, 30, 1),
    ]
    arms.forEach((pts, i) => b.push(path(taper(pts, i === 4 ? 12 : 78, i === 4 ? 40 : 10), { fill: '#0a0a0e', stroke: '#3a2a44', 'stroke-width': 2.5, 'stroke-linejoin': 'round' })))
    b.push(circ(960, 590, 44, { fill: '#0a0a0e', stroke: '#6d1a17', 'stroke-width': 5 }))
    b.push(circ(960, 590, 16, { fill: '#b93226' }))
    b.push(vignette(D, 'vg', '#03050a', 0.6))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'ill-ruyi-awake',
    assetType: 'illustration',
    name: '如意坊醒来',
    description: '晨光透窗，榻上的人睁开眼，手上缠着新换的绷带。',
    file: 'illustrations/ill-ruyi-awake.svg',
    width: 1920,
    height: 1080,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('wall', 0, 0, 0, 1, [[0, '#6b4a36'], [0.6, '#8c6648'], [1, '#5a3d2c']]) }))
    b.push(rect(0, 0, 1920, 64, { fill: '#3a261c', ...LS }))
    const wx = 190
    const wy = 150
    const ww = 420
    const wh = 360
    b.push(rect(wx - 24, wy - 24, ww + 48, wh + 48, { fill: '#3a261c', ...LS }))
    b.push(rect(wx, wy, ww, wh, { fill: D.lg('win', 0, 0, 0, 1, [[0, '#fffaf0'], [1, '#f6e6c2']]) }))
    b.push(circ(wx + 300, wy + 110, 52, { fill: '#fff3d0' }))
    b.push(path(`M${wx},${wy + 250} Q${wx + 130},${wy + 170} ${wx + 260},${wy + 230} Q${wx + 340},${wy + 180} ${wx + ww},${wy + 240} L${wx + ww},${wy + wh} L${wx},${wy + wh} Z`, { fill: '#d98a6a', opacity: 0.45 }))
    for (let i = 1; i < 4; i++) b.push(ln(wx + (ww / 4) * i, wy, wx + (ww / 4) * i, wy + wh, { stroke: '#3a261c', 'stroke-width': 9 }))
    for (let i = 1; i < 3; i++) b.push(ln(wx, wy + (wh / 3) * i, wx + ww, wy + (wh / 3) * i, { stroke: '#3a261c', 'stroke-width': 9 }))
    b.push(poly([[wx, wy + wh], [wx + ww, wy + wh], [1500, 1080], [620, 1080]], { fill: D.lg('shaft', 0, 0, 0, 1, [[0, '#fff3d6', 0.4], [1, '#fff3d6', 0.03]]) }))
    b.push(rect(0, 790, 1920, 290, { fill: D.lg('floor', 0, 0, 0, 1, [[0, '#6b4a36'], [1, '#3a261c']]) }))
    for (let i = 0; i < 9; i++) b.push(ln(0, 800 + i * 34, 1920, 800 + i * 34, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.35 }))
    // 榻
    b.push(g([
      rect(520, 560, 1180, 40, { fill: '#c9b07a', ...LS }),
      rect(500, 600, 1220, 110, { fill: '#5a3a28', ...LS }),
      rect(530, 620, 1160, 70, { fill: 'none', stroke: C.gold, 'stroke-width': 3, opacity: 0.7 }),
      rect(500, 710, 50, 90, { fill: '#4a2f20', ...LS }),
      rect(1670, 710, 50, 90, { fill: '#4a2f20', ...LS }),
      rect(500, 440, 40, 130, { fill: '#5a3a28', ...LS }),
      rect(500, 440, 1200, 26, { fill: '#5a3a28', ...LS }),
    ]))
    // 枕与被
    b.push(rect(570, 516, 200, 50, { fill: '#eef2ee', ...LS, rx: 16 }))
    b.push(path('M740,560 Q880,450 1100,480 Q1360,500 1640,560 L1640,600 L740,600 Z', { fill: '#a8d5cf', ...LS }))
    b.push(path('M800,560 Q920,490 1100,510 Q1300,530 1560,566', { fill: 'none', stroke: '#7fb8a8', 'stroke-width': 5, opacity: 0.8 }))
    // 人
    b.push(g([
      rect(676, 470, 44, 50, { fill: '#f0d9c4', ...LS }),
      ell(700, 440, 56, 50, { fill: '#f0d9c4', ...LS }),
      path('M644,440 Q640,372 704,376 Q770,378 756,440 Q740,404 700,402 Q664,404 644,440 Z', { fill: '#17171b', ...LS }),
      ell(706, 372, 20, 18, { fill: '#17171b', ...LS }),
      rect(692, 374, 28, 8, { fill: C.gold, ...LS }),
      path('M690,446 q8,-8 16,0', { fill: 'none', stroke: C.line, 'stroke-width': 2.5, 'stroke-linecap': 'round' }),
      path('M712,446 q8,-8 16,0', { fill: 'none', stroke: C.line, 'stroke-width': 2.5, 'stroke-linecap': 'round' }),
      path('M698,468 q10,6 20,0', { fill: 'none', stroke: C.line, 'stroke-width': 2.5, 'stroke-linecap': 'round' }),
    ]))
    // 包扎的手
    const band = [
      path('M1040,500 L1210,486 L1216,530 L1044,548 Z', { fill: '#f0d9c4', ...LS }),
      rect(1060, 490, 150, 52, { fill: '#fbf8ef', ...LS, transform: 'rotate(-6 1135 516)' }),
    ]
    for (let i = 0; i < 5; i++) band.push(ln(1076 + i * 30, 492 - i * 3, 1082 + i * 30, 542 - i * 3, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.5 }))
    band.push(ell(1238, 506, 34, 22, { fill: '#f0d9c4', ...LS }), rect(1300, 476, 46, 60, { fill: '#eef2ee', ...LS }))
    b.push(g(band))
    // 案与药碗、青灯
    b.push(g([
      rect(1420, 560, 400, 26, { fill: '#8a6244', ...LS }),
      rect(1440, 586, 360, 110, { fill: '#5a3a28', ...LS }),
      rect(1440, 696, 36, 96, { fill: '#4a2f20', ...LS }),
      rect(1764, 696, 36, 96, { fill: '#4a2f20', ...LS }),
      path('M1500,520 Q1500,560 1550,560 Q1600,560 1600,520 Z', { fill: '#3f3a36', ...LS }),
      ell(1550, 520, 50, 12, { fill: '#6b4a36', ...LS }),
      circ(1700, 470, 110, { fill: D.rg('lampglow', 0.5, 0.5, 0.5, [[0, '#9fe0cf', 0.5], [1, '#9fe0cf', 0]]) }),
      rect(1676, 548, 48, 12, { fill: '#3a261c', rx: 3 }),
      rect(1692, 510, 16, 40, { fill: '#8f7446', ...LS }),
      ell(1700, 470, 40, 48, { fill: D.lg('shade', 0, 0, 0, 1, [[0, '#b9e6da'], [1, '#5fa596']]), ...LS }),
    ]))
    b.push(vignette(D, 'vg', '#1a0f0a', 0.45))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'ill-ruokui-lingxi',
    assetType: 'illustration',
    name: '若葵察觉异常灵息',
    description: '指尖凝出的灵力与一缕黑气相触。',
    file: 'illustrations/ill-ruokui-lingxi.svg',
    width: 1920,
    height: 1080,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('bg', 0, 0, 0, 1, [[0, '#1d1925'], [0.6, '#34293b'], [1, '#1a1520']]) }))
    b.push(rect(1380, 110, 380, 300, { fill: '#241f2e', ...LS }))
    b.push(ln(1570, 110, 1570, 410, { stroke: C.line, 'stroke-width': 6 }))
    b.push(ln(1380, 260, 1760, 260, { stroke: C.line, 'stroke-width': 6 }))
    b.push(circ(1700, 640, 260, { fill: D.rg('lampglow', 0.5, 0.5, 0.5, [[0, '#9fe0cf', 0.32], [1, '#9fe0cf', 0]]) }))
    b.push(rect(0, 790, 1920, 290, { fill: D.lg('tb', 0, 0, 0, 1, [[0, '#4a3328'], [1, '#241814']]) }))
    // 黑气自左
    const arms = [
      wavy([[-40, 250], [300, 330], [600, 400], [820, 456], [905, 480]], 40, 1.5),
      wavy([[-40, 640], [320, 590], [620, 536], [830, 502], [905, 488]], 40, 1.5),
      wavy([[-40, 440], [380, 452], [660, 470], [905, 484]], 26, 1.5),
    ]
    for (const pts of arms) b.push(path(taper(pts, 96, 8), { fill: '#0a0a0e', stroke: '#3a2a44', 'stroke-width': 2.5, 'stroke-linejoin': 'round' }))
    // 相触处
    b.push(circ(915, 484, 120, { fill: D.rg('clash', 0.5, 0.5, 0.5, [[0, '#eef2ee', 0.95], [0.4, '#a8d5cf', 0.5], [1, '#a8d5cf', 0]]) }))
    for (let i = 0; i < 5; i++) b.push(ln(1010, 484, 915 + (i - 2) * 14, 484 + (i - 2) * 22, { stroke: '#eef2ee', 'stroke-width': 2.5, 'stroke-linecap': 'round', opacity: 0.85 }))
    b.push(circ(915, 484, 18, { fill: '#eef2ee', stroke: '#7fb8a8', 'stroke-width': 3 }))
    // 手（自右）
    b.push(g([
      path('M1920,360 L1420,410 Q1380,520 1400,650 L1920,720 Z', { fill: '#a8d5cf', ...LS }),
      path('M1420,410 Q1380,520 1400,650 L1340,640 Q1322,520 1356,420 Z', { fill: '#eef2ee', ...LS }),
      path('M1356,430 Q1260,420 1210,460 Q1180,500 1200,560 Q1230,620 1340,630 Z', { fill: '#f0d9c4', ...LS }),
      path('M1222,462 L1030,470 q-24,2 -24,16 q0,14 24,16 L1222,512 Z', { fill: '#f0d9c4', ...LS }),
      ell(1032, 486, 12, 8, { fill: '#fbeee2', stroke: C.line, 'stroke-width': 1.5 }),
      ell(1216, 536, 38, 17, { fill: '#f0d9c4', ...LS }),
      ell(1230, 563, 36, 16, { fill: '#f0d9c4', ...LS }),
      ell(1248, 588, 32, 15, { fill: '#f0d9c4', ...LS }),
      ell(1284, 612, 40, 15, { fill: '#f0d9c4', ...LS, transform: 'rotate(-18 1284 612)' }),
      path('M1352,428 Q1330,520 1346,638', { fill: 'none', stroke: C.maple, 'stroke-width': 9, 'stroke-linecap': 'round' }),
      circ(1336, 524, 10, { fill: C.maple, stroke: C.line, 'stroke-width': 2 }),
      path('M1336,534 l-10,30 M1336,534 l12,28', { fill: 'none', stroke: C.maple, 'stroke-width': 4, 'stroke-linecap': 'round' }),
    ]))
    b.push(vignette(D, 'vg', '#060409', 0.6))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'ill-half-maple',
    assetType: 'illustration',
    name: '半片枫叶印记',
    description: '白纸上显出暗红的半片枫叶纹路，一旁搁着银针。',
    file: 'illustrations/ill-half-maple.svg',
    width: 1920,
    height: 1080,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('tb', 0, 0, 0, 1, [[0, '#6b4a36'], [1, '#3a261c']]) }))
    for (let i = 0; i < 12; i++) {
      const y = 40 + i * 90
      const k = i % 2 ? 14 : -14
      b.push(path(`M0,${y} q480,${k} 960,0 q480,${-k} 960,0`, { fill: 'none', stroke: C.line, 'stroke-width': 1.5, opacity: 0.25 }))
    }
    const q = [
      rect(454, 166, 1080, 640, { fill: '#1a1412', opacity: 0.25 }),
      rect(440, 150, 1080, 640, { fill: '#fbf8ef', ...LS }),
      g(
        [
          path(HALF_LEAF_D, { fill: '#8f231c', opacity: 0.16, stroke: '#8f231c', 'stroke-width': 0.014 }),
          path('M0,0 L0,-0.9 M0,0 L0.55,-0.62 M0,0 L0.9,-0.05 M0,0 L0.6,0.5 M0,0 L0.1,0.85', { fill: 'none', stroke: '#8f231c', 'stroke-width': 0.012, 'stroke-linecap': 'round', opacity: 0.85 }),
          path('M0,0.3 q-0.03,0.3 -0.12,0.5', { fill: 'none', stroke: '#8f231c', 'stroke-width': 0.02, 'stroke-linecap': 'round' }),
        ],
        { transform: 'translate(860 420) scale(250)' },
      ),
      poly([[1060, 720], [1430, 430], [1442, 440], [1070, 732]], { fill: '#dfe5ea', ...LS }),
      ln(1070, 724, 1432, 436, { stroke: '#ffffff', 'stroke-width': 1.5, opacity: 0.85 }),
      circ(1058, 734, 13, { fill: 'none', stroke: '#b9c2c9', 'stroke-width': 5 }),
    ]
    b.push(g(q, { transform: 'rotate(-4 980 470)' }))
    b.push(g([ell(250, 640, 120, 50, { fill: '#2a2420', ...LS }), ell(250, 634, 96, 36, { fill: '#14110f' })]))
    b.push(vignette(D, 'vg', '#120a06', 0.55))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'ill-qin-forbidden-clue',
    assetType: 'illustration',
    name: '古琴与禁地线索',
    description: '琴身内侧浮现暗红半叶纹路，门外远处是石门的轮廓。',
    file: 'illustrations/ill-qin-forbidden-clue.svg',
    width: 1920,
    height: 1080,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('bg', 0, 0, 0, 1, [[0, '#0c101c'], [0.6, '#1b2132'], [1, '#0e111a']]) }))
    // 门外：山影与石门轮廓（门后之事不予呈现）
    b.push(g([
      rect(600, 90, 720, 400, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#1c2846'], [1, '#3d4d6e']]) }),
      ridge({ seed: 151, base: 380, amp: 150, n: 4, w: 720, bottom: 500, fill: '#232e4a' }),
      path('M886,440 L886,286 Q960,216 1034,286 L1034,440 Z', { fill: '#131a2b', stroke: C.line, 'stroke-width': 2.5 }),
      ln(960, 244, 960, 440, { stroke: C.line, 'stroke-width': 3 }),
      circ(960, 330, 34, { fill: 'none', stroke: '#2a3550', 'stroke-width': 5 }),
      rect(600, 400, 720, 90, { fill: D.lg('mst', 0, 0, 0, 1, [[0, '#3d4d6e', 0], [1, '#3d4d6e', 0.8]]) }),
    ]))
    b.push(rect(590, 80, 740, 420, { fill: 'none', stroke: '#3a261c', 'stroke-width': 24 }))
    b.push(poly([[600, 490], [1320, 490], [1560, 620], [420, 680]], { fill: '#cfd8ea', opacity: 0.1 }))
    // 琴案
    b.push(g([
      rect(300, 750, 1320, 40, { fill: '#6b4a36', ...LS }),
      rect(340, 790, 60, 290, { fill: '#4a3024', ...LS }),
      rect(1520, 790, 60, 290, { fill: '#4a3024', ...LS }),
      rect(400, 812, 1120, 30, { fill: '#4a3024', ...LS }),
    ]))
    // 琴（侧倾，可见琴身内侧）
    const lerp = (p, q2, t) => [p[0] + (q2[0] - p[0]) * t, p[1] + (q2[1] - p[1]) * t]
    const q = [
      poly([[470, 600], [1520, 560], [1560, 610], [500, 654]], { fill: D.lg('top', 0, 0, 0, 1, [[0, '#4a3228'], [1, '#2a1c18']]), ...LS }),
      poly([[500, 654], [1560, 610], [1560, 722], [500, 766]], { fill: '#1c1513', ...LS }),
      poly([[1440, 566], [1472, 564], [1512, 612], [1480, 614]], { fill: '#6d3a26', ...LS }),
      poly([[518, 600], [540, 599], [574, 650], [554, 652]], { fill: '#6d3a26', ...LS }),
    ]
    for (let i = 0; i < 7; i++) {
      const h = lerp([1452, 570], [1500, 610], i / 6)
      const t = lerp([530, 603], [568, 648], i / 6)
      q.push(ln(h[0], h[1], t[0], t[1], { stroke: '#e6dcc6', 'stroke-width': 1.8 }))
    }
    for (let i = 0; i < 13; i++) {
      const p = lerp([540, 606], [1500, 566], (i + 0.5) / 13)
      q.push(circ(p[0], p[1] + 8, i === 6 ? 6 : 4, { fill: '#eef2ee', stroke: C.line, 'stroke-width': 1.2 }))
    }
    b.push(g(q))
    // 琴身内侧浮现的暗红半叶纹路
    b.push(ell(1030, 692, 190, 70, { fill: D.rg('mglow', 0.5, 0.5, 0.5, [[0, '#b93226', 0.55], [1, '#b93226', 0]]) }))
    b.push(g([
      path(HALF_LEAF_D, { fill: D.lg('mk', 0, 0, 1, 1, [[0, '#c23a2c'], [1, '#7d1d17']]), stroke: '#3a1210', 'stroke-width': 0.03 }),
      path('M0,0 L0,-0.9 M0,0 L0.55,-0.62 M0,0 L0.9,-0.05 M0,0 L0.6,0.5 M0,0 L0.1,0.85', { fill: 'none', stroke: '#3a1210', 'stroke-width': 0.03, 'stroke-linecap': 'round', opacity: 0.7 }),
    ], { transform: 'translate(1010 692) scale(46)' }))
    b.push(vignette(D, 'vg', '#04060c', 0.6))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

/* ================================================================ 立绘（900×1400，透明底） */
const EXPR = {
  calm: { browIn: 0, browOut: 2, browCtl: -10, open: 1, mouth: 'M-26,0 Q0,3 26,0' },
  alert: { browIn: 11, browOut: -7, browCtl: -2, open: 0.72, mouth: 'M-19,3 Q0,-3 19,3' },
  gentle: { browIn: -3, browOut: 8, browCtl: -16, open: 0.86, mouth: 'M-29,-5 Q0,10 29,-5' },
}
const EXPR_NAME = { calm: '平静', alert: '警觉', gentle: '温和' }
const POSE_NAME = { front: '正面', turn: '侧身' }

/** 五官：表情只改眉、眼、嘴；dx 为侧身时的五官偏移 */
const faceLayer = ({ expr, dx = 0, far = 1, cx = 450, cy = 340, skin = '#f2ddc9', iris = '#3a2a22', brow = '#17171b', lip = '#b9605a' }) => {
  const e = EXPR[expr]
  const shape = []
  const feats = []
  shape.push(ell(cx + 100, cy + 8, 16, 26, { fill: skin, ...LS }))
  if (far === 1) shape.push(ell(cx - 100, cy + 8, 16, 26, { fill: skin, ...LS }))
  shape.push(
    path(
      `M${f(cx - 98 * far)},${cy - 20} Q${f(cx - 98 * far)},${cy + 72} ${f(cx - 42 * far)},${cy + 112} Q${f(cx + dx * 0.4)},${cy + 132} ${f(cx + 42)},${cy + 112} Q${f(cx + 98)},${cy + 72} ${f(cx + 98)},${cy - 20} Q${f(cx + 98)},${cy - 126} ${f(cx)},${cy - 126} Q${f(cx - 98 * far)},${cy - 126} ${f(cx - 98 * far)},${cy - 20} Z`,
      { fill: skin, ...LS },
    ),
  )
  for (const side of [-1, 1]) {
    const k = side < 0 ? far : 1
    const ex = cx + side * 42 * k + dx
    const ey = cy + 6
    const w = 27 * k
    feats.push(path(`M${f(ex - w)},${ey} Q${f(ex)},${f(ey - 17 * e.open)} ${f(ex + w)},${ey} Q${f(ex)},${f(ey + 11 * e.open)} ${f(ex - w)},${ey} Z`, { fill: '#fbf8ef', stroke: C.line, 'stroke-width': 1.5 }))
    feats.push(circ(ex + dx * 0.25, ey - 1, 11.5, { fill: iris }))
    feats.push(circ(ex + dx * 0.25, ey - 1, 5.5, { fill: '#17171b' }))
    feats.push(circ(ex + dx * 0.25 - 4, ey - 5, 3, { fill: '#ffffff' }))
    feats.push(path(`M${f(ex - w - 2)},${ey + 1} Q${f(ex)},${f(ey - 19 * e.open)} ${f(ex + w + 2)},${ey + 1}`, { fill: 'none', stroke: C.line, 'stroke-width': 4.5, 'stroke-linecap': 'round' }))
    feats.push(path(`M${f(ex - w + 5)},${ey + 2} Q${f(ex)},${f(ey + (expr === 'gentle' ? 3 : 10 * e.open))} ${f(ex + w - 5)},${ey + 2}`, { fill: 'none', stroke: C.line, 'stroke-width': 1.5, 'stroke-linecap': 'round', opacity: 0.7 }))
    const by = cy - 28
    const inX = ex - side * 24 * k
    const outX = ex + side * 28 * k
    feats.push(path(`M${f(inX)},${f(by + e.browIn)} Q${f((inX + outX) / 2)},${f(by + e.browCtl)} ${f(outX)},${f(by + e.browOut)}`, { fill: 'none', stroke: brow, 'stroke-width': 7, 'stroke-linecap': 'round' }))
    if (expr === 'gentle') feats.push(ell(ex, cy + 50, 20, 11, { fill: '#e59a8a', opacity: 0.3 }))
  }
  feats.push(path(`M${f(cx + dx * 1.3)},${cy + 30} q${f(-8 + dx * 0.2)},16 ${f(4 + dx * 0.2)},20`, { fill: 'none', stroke: '#b98f78', 'stroke-width': 2.5, 'stroke-linecap': 'round' }))
  feats.push(g(path(e.mouth, { fill: 'none', stroke: lip, 'stroke-width': 4, 'stroke-linecap': 'round' }), { transform: `translate(${f(cx + dx)} ${cy + 80})` }))
  return { shape: shape.join(''), feats: feats.join('') }
}

const neckLayer = (skin) => path('M416,430 L410,548 L490,548 L484,430 Z', { fill: skin, ...LS })

const robeFront = (c) => [
  path('M200,600 Q150,640 142,760 L126,1400 L250,1400 L270,830 Q256,690 284,606 Z', { fill: c.shade, ...LS }),
  path('M700,600 Q750,640 758,760 L774,1400 L650,1400 L630,830 Q644,690 616,606 Z', { fill: c.shade, ...LS }),
  path('M284,606 L398,524 L502,524 L616,606 Q644,690 630,830 L650,1400 L250,1400 L270,830 Q256,690 284,606 Z', { fill: c.main, ...LS }),
  neckLayer(c.skin),
  poly([[404,518], [450,612], [496,518], [474,510], [450,574], [426,510]], { fill: c.collar, ...LS }),
  path('M398,524 L420,510 L556,790 L536,812 Z', { fill: c.trim, ...LS }),
  path('M502,524 L480,510 L452,606 L470,640 Z', { fill: c.trim, ...LS }),
  path('M264,1000 L636,1000 L638,1062 L262,1062 Z', { fill: c.belt, ...LS }),
  rect(263, 1022, 374, 10, { fill: c.beltTrim }),
]

const robeTurn = (c) => [
  path('M250,586 Q204,626 196,740 L182,1400 L286,1400 L300,810 Q290,670 312,596 Z', { fill: c.shade, ...LS }),
  path('M312,596 L398,524 L502,524 L624,606 Q658,700 644,836 L672,1400 L286,1400 L300,810 Q290,670 312,596 Z', { fill: c.main, ...LS }),
  path('M624,606 Q708,616 762,664 Q808,724 818,844 L838,1400 L672,1400 L644,836 Q658,700 624,606 Z', { fill: c.main, ...LS }),
  path('M672,1400 L644,836 Q652,748 640,690 L678,1400 Z', { fill: c.shade, opacity: 0.55 }),
  neckLayer(c.skin),
  poly([[404,518], [446,614], [496,518], [474,510], [446,576], [426,510]], { fill: c.collar, ...LS }),
  path('M502,524 L480,510 L350,800 L372,822 Z', { fill: c.trim, ...LS }),
  path('M398,524 L420,510 L446,606 L430,640 Z', { fill: c.trim, ...LS }),
  path('M296,1000 L652,1000 L655,1062 L294,1062 Z', { fill: c.belt, ...LS }),
  rect(295, 1022, 358, 10, { fill: c.beltTrim }),
]

/** 衣纹云纹 */
const swirl = (x, y, s, color, flip = 1) =>
  path(
    `M${f(x)},${f(y)} q${f(26 * s * flip)},${f(-34 * s)} ${f(56 * s * flip)},${f(-10 * s)} q${f(22 * s * flip)},${f(18 * s)} ${f(-4 * s * flip)},${f(34 * s)} q${f(-26 * s * flip)},${f(14 * s)} ${f(-32 * s * flip)},${f(-10 * s)}`,
    { fill: 'none', stroke: color, 'stroke-width': f(4 * s), 'stroke-linecap': 'round', opacity: 0.85 },
  )

const HEAD_S = 1.45
const HEAD_XF = `translate(${f(450 - 450 * HEAD_S)} ${f(340 - 340 * HEAD_S)}) scale(${HEAD_S})`
const BODY_XF = 'translate(0 40)'

const buildHuman = (c, expr, pose) => {
  const T = pose === 'turn'
  const D = makeDefs()
  const head = []
  const body = (T ? robeTurn(c) : robeFront(c)).join('')
  const face = faceLayer({ expr, dx: T ? -20 : 0, far: T ? 0.86 : 1, skin: c.skin, iris: c.iris, brow: c.brow || c.hair, lip: c.lip })
  head.push(face.shape)
  if (c.faceExtra) head.push(c.faceExtra(T, expr))
  head.push(face.feats)
  if (T) head.push(path('M470,206 Q572,214 568,358 Q554,270 470,246 Z', { fill: c.hair, ...LS }))
  head.push(c.frontHair(T))
  return doc(
    900,
    1400,
    D.out(),
    [g(c.backHair(T), { transform: HEAD_XF }), g(body + (c.extras ? c.extras(T) : ''), { transform: BODY_XF }), g(head.join(''), { transform: HEAD_XF })].join(''),
  )
}

const HAIR = '#17171b'
const CHARS = [
  {
    dir: 'lijunying',
    id: 'li-junying',
    name: '李俊颖',
    desc: '玄衣金带、高束发髻的青年皇子。',
    skin: '#f2ddc9',
    iris: '#3a2a22',
    hair: HAIR,
    main: '#17171b',
    shade: '#25252d',
    collar: '#eef2ee',
    trim: '#b08d57',
    belt: '#b08d57',
    beltTrim: '#7d6238',
    backHair: (T) =>
      g([
        path('M450,186 Q560,186 574,300 Q590,430 600,560 Q606,680 580,800 L320,800 Q294,680 300,560 Q310,430 326,300 Q340,186 450,186 Z', { fill: HAIR, ...LS }),
        ell(T ? 462 : 450, 170, 48, 56, { fill: HAIR, ...LS }),
      ], T ? { transform: 'translate(22 0)' } : {}),
    frontHair: (T) => {
      const o = T ? -14 : 0
      const a = T ? 26 : 44
      const b = T ? 58 : 44
      return g([
        path(`M${352 + o},330 Q${340 + o},236 450,214 Q${560 + o},236 ${548 + o},330 Q${520 + o},270 450,256 Q${380 + o},270 ${352 + o},330 Z`, { fill: HAIR, ...LS }),
        path(taper([[356, 300], [338, 420], [344, 560], [354, 760]], a, 12), { fill: HAIR, ...LS }),
        path(taper([[544, 300], [562, 420], [556, 560], [546, 760]], b, 12), { fill: HAIR, ...LS }),
        path(`M${404 + (T ? 12 : 0)},226 L${420 + (T ? 12 : 0)},186 L${436 + (T ? 12 : 0)},214 L${450 + (T ? 12 : 0)},180 L${464 + (T ? 12 : 0)},214 L${480 + (T ? 12 : 0)},186 L${496 + (T ? 12 : 0)},226 Z`, { fill: '#b08d57', ...LS }),
        circ(450 + (T ? 12 : 0), 208, 7, { fill: '#7fb8a8', stroke: C.line, 'stroke-width': 1.5 }),
      ])
    },
    extras: (T) => {
      const x = T ? 470 : 450
      return g([
        swirl(310, 770, 1.2, '#b08d57'),
        swirl(560, 840, 1.2, '#b08d57', -1),
        swirl(190, 1170, 1.5, '#b08d57'),
        swirl(700, 1170, 1.5, '#b08d57', -1),
        ln(x, 1062, x, 1120, { stroke: '#b08d57', 'stroke-width': 3 }),
        circ(x, 1140, 22, { fill: '#7fb8a8', ...LS }),
        path(`M${x},1162 l-8,44 h16 Z`, { fill: '#7fb8a8', ...LS }),
      ])
    },
  },
  {
    dir: 'ruokui',
    id: 'ruokui',
    name: '若葵',
    desc: '月白衣裙、发挽脑后、手腕系红绳的如意坊主人。',
    skin: '#f6e4d4',
    iris: '#d9a441',
    hair: HAIR,
    main: '#eef2ee',
    shade: '#cfe0dc',
    collar: '#a8d5cf',
    trim: '#a8d5cf',
    belt: '#a8d5cf',
    beltTrim: '#e3c98a',
    backHair: (T) =>
      g([
        path('M450,190 Q556,190 570,300 Q584,430 590,560 Q596,700 570,840 L330,840 Q304,700 310,560 Q316,430 330,300 Q344,190 450,190 Z', { fill: HAIR, ...LS }),
        ell(T ? 372 : 330, 292, 76, 64, { fill: HAIR, ...LS }),
        ln(T ? 350 : 300, 262, T ? 250 : 200, 214, { stroke: '#8a6244', 'stroke-width': 9, 'stroke-linecap': 'round' }),
        ln(T ? 350 : 300, 296, T ? 240 : 190, 290, { stroke: '#8a6244', 'stroke-width': 9, 'stroke-linecap': 'round' }),
        circ(T ? 250 : 200, 214, 9, { fill: '#e3c98a', stroke: C.line, 'stroke-width': 1.5 }),
        circ(T ? 240 : 190, 290, 9, { fill: '#e3c98a', stroke: C.line, 'stroke-width': 1.5 }),
      ]),
    frontHair: (T) => {
      const o = T ? -12 : 0
      const a = T ? 30 : 46
      const b = T ? 54 : 46
      return g([
        path(`M${350 + o},334 Q${340 + o},232 450,214 Q${560 + o},232 ${550 + o},334 Q${530 + o},290 ${482 + o},268 Q${450 + o},300 ${418 + o},268 Q${370 + o},290 ${350 + o},334 Z`, { fill: HAIR, ...LS }),
        path(taper([[364, 310], [348, 480], [370, 660], [358, 900]], a, 12), { fill: HAIR, ...LS }),
        path(taper([[536, 310], [552, 480], [530, 660], [542, 900]], b, 12), { fill: HAIR, ...LS }),
      ])
    },
    extras: (T) => {
      const x = T ? 756 : 188
      return g([
        leaf(320, 800, 18, 30, '#a8d5cf', 0.8),
        leaf(560, 860, 18, -40, '#a8d5cf', 0.8),
        leaf(440, 1180, 20, 80, '#a8d5cf', 0.8),
        ell(x, 1362, 40, 30, { fill: '#f6e4d4', ...LS }),
        path(`M${x - 50},1318 q50,-20 100,0`, { fill: 'none', stroke: '#b93226', 'stroke-width': 9, 'stroke-linecap': 'round' }),
        circ(x, 1306, 10, { fill: '#b93226', stroke: C.line, 'stroke-width': 2 }),
      ])
    },
  },
  {
    dir: 'xiaoruyu',
    id: 'xiao-ruyu',
    name: '萧如玉',
    desc: '月白玉色衣袍、高髻玉簪的端庄王后。',
    skin: '#f4e2d2',
    iris: '#3a2a22',
    hair: HAIR,
    main: '#eceff0',
    shade: '#cfd8d6',
    collar: '#b9cfc6',
    trim: '#b9cfc6',
    belt: '#b9cfc6',
    beltTrim: '#9aa0a3',
    backHair: (T) =>
      g([
        path('M450,188 Q558,188 572,300 Q586,430 592,560 Q598,720 574,900 L326,900 Q302,720 308,560 Q314,430 328,300 Q342,188 450,188 Z', { fill: HAIR, ...LS }),
        ell(T ? 458 : 450, 168, 62, 54, { fill: HAIR, ...LS }),
      ]),
    frontHair: (T) => {
      const o = T ? -14 : 0
      const k = T ? 8 : 0
      return g([
        path(`M${350 + o},338 Q${338 + o},232 450,214 Q${562 + o},232 ${550 + o},338 Q${526 + o},262 450,250 Q${374 + o},262 ${350 + o},338 Z`, { fill: HAIR, ...LS }),
        path(taper([[356, 300], [336, 460], [350, 640], [342, 880]], T ? 26 : 40, 10), { fill: HAIR, ...LS }),
        path(taper([[544, 300], [564, 460], [550, 640], [558, 880]], T ? 52 : 40, 10), { fill: HAIR, ...LS }),
        ln(372 + k, 172, 540 + k, 160, { stroke: '#b9cfc6', 'stroke-width': 10, 'stroke-linecap': 'round' }),
        circ(540 + k, 160, 12, { fill: '#eef2ee', stroke: C.line, 'stroke-width': 1.5 }),
        ln(540 + k, 172, 534 + k, 204, { stroke: '#b9cfc6', 'stroke-width': 3 }),
      ])
    },
    extras: (T) => g([swirl(310, 770, 1.2, '#b9cfc6'), swirl(560, 840, 1.2, '#b9cfc6', -1), swirl(190, 1170, 1.5, '#b9cfc6'), swirl(700, 1170, 1.5, '#b9cfc6', -1)]),
  },
  {
    dir: 'milinna',
    id: 'mi-linna',
    name: '芈琳娜',
    desc: '金红宫装、金饰繁复的华贵王后。',
    skin: '#f4e0d0',
    iris: '#3a2a22',
    hair: HAIR,
    lip: '#9c2a22',
    main: '#c9a24a',
    shade: '#b08d57',
    collar: '#9c2a22',
    trim: '#9c2a22',
    belt: '#9c2a22',
    beltTrim: '#c9a24a',
    faceExtra: (T) => ell(450 + (T ? -20 : 0), 296, 7, 10, { fill: '#b93226' }),
    backHair: (T) =>
      g([
        path('M450,188 Q560,188 574,300 Q588,430 596,560 Q602,700 580,860 L320,860 Q298,700 304,560 Q312,430 326,300 Q340,188 450,188 Z', { fill: HAIR, ...LS }),
        ell(T ? 460 : 450, 162, 68, 58, { fill: HAIR, ...LS }),
        ell(T ? 462 : 450, 100, 42, 36, { fill: HAIR, ...LS }),
      ]),
    frontHair: (T) => {
      const o = T ? -14 : 0
      const k = T ? 10 : 0
      return g([
        path(`M${350 + o},334 Q${338 + o},232 450,214 Q${562 + o},232 ${550 + o},334 Q${526 + o},270 450,256 Q${374 + o},270 ${350 + o},334 Z`, { fill: HAIR, ...LS }),
        path(taper([[356, 300], [338, 460], [350, 620], [344, 800]], T ? 26 : 40, 10), { fill: HAIR, ...LS }),
        path(taper([[544, 300], [562, 460], [550, 620], [556, 800]], T ? 52 : 40, 10), { fill: HAIR, ...LS }),
        path(`M${388 + k},228 Q${450 + k},198 ${512 + k},228 L${522 + k},198 L${496 + k},210 L${450 + k},172 L${404 + k},210 L${378 + k},198 Z`, { fill: '#c9a24a', ...LS }),
        circ(450 + k, 206, 8, { fill: '#9c2a22', stroke: C.line, 'stroke-width': 1.5 }),
        path('M340,252 l-28,-32 l10,48 Z', { fill: '#c9a24a', ...LS }),
        path('M560,252 l28,-32 l-10,48 Z', { fill: '#c9a24a', ...LS }),
        ln(328, 264, 328, 330, { stroke: '#c9a24a', 'stroke-width': 3 }),
        circ(328, 338, 7, { fill: '#c9a24a', stroke: C.line, 'stroke-width': 1.5 }),
        ln(572, 264, 572, 330, { stroke: '#c9a24a', 'stroke-width': 3 }),
        circ(572, 338, 7, { fill: '#c9a24a', stroke: C.line, 'stroke-width': 1.5 }),
        ln(350, 372, 350, 408, { stroke: '#c9a24a', 'stroke-width': 3 }),
        circ(350, 416, 7, { fill: '#c9a24a', stroke: C.line, 'stroke-width': 1.5 }),
        ln(550, 372, 550, 408, { stroke: '#c9a24a', 'stroke-width': 3 }),
        circ(550, 416, 7, { fill: '#c9a24a', stroke: C.line, 'stroke-width': 1.5 }),
      ])
    },
    extras: (T) => g([swirl(300, 760, 1.3, '#9c2a22'), swirl(580, 850, 1.3, '#9c2a22', -1), swirl(180, 1170, 1.6, '#9c2a22'), swirl(710, 1170, 1.6, '#9c2a22', -1), circ(450, 1030, 12, { fill: '#c9a24a', stroke: C.line, 'stroke-width': 2 })]),
  },
  {
    dir: 'liye',
    id: 'li-ye',
    name: '李烨',
    desc: '玄金礼服、鬓边白发的中年君王。',
    skin: '#e9cfb8',
    iris: '#2a1f1c',
    hair: '#1b1b20',
    brow: '#2a2a30',
    lip: '#8f5a4e',
    main: '#15151a',
    shade: '#24242c',
    collar: '#5c6068',
    trim: '#a8834c',
    belt: '#a8834c',
    beltTrim: '#5c6068',
    faceExtra: (T) => {
      const d = T ? -20 : 0
      return g([
        path(`M${410 + d},262 q40,-8 80,0 M${420 + d},278 q30,-6 60,0`, { fill: 'none', stroke: '#b98f78', 'stroke-width': 2, 'stroke-linecap': 'round', opacity: 0.7 }),
        path(`M${400 + d},400 q-10,16 -4,34 M${500 + d},400 q10,16 4,34`, { fill: 'none', stroke: '#b98f78', 'stroke-width': 2.5, 'stroke-linecap': 'round', opacity: 0.7 }),
        path(`M${412 + d},424 Q${450 + d},490 ${488 + d},424 Q${476 + d},464 ${450 + d},472 Q${424 + d},464 ${412 + d},424 Z`, { fill: '#6f7379', ...LS }),
        path(`M${416 + d},404 q18,-10 34,0 q16,-10 34,0`, { fill: 'none', stroke: '#4a4d52', 'stroke-width': 6, 'stroke-linecap': 'round' }),
      ])
    },
    backHair: (T) =>
      g([
        path('M450,190 Q556,190 570,300 Q584,420 590,520 Q596,640 580,720 L320,720 Q304,640 310,520 Q316,420 330,300 Q344,190 450,190 Z', { fill: '#1b1b20', ...LS }),
        ell(T ? 458 : 450, 176, 40, 44, { fill: '#1b1b20', ...LS }),
      ]),
    frontHair: (T) => {
      const o = T ? -14 : 0
      const k = T ? 8 : 0
      return g([
        path(`M${352 + o},330 Q${340 + o},236 450,216 Q${560 + o},236 ${548 + o},330 Q${524 + o},268 450,258 Q${376 + o},268 ${352 + o},330 Z`, { fill: '#1b1b20', ...LS }),
        path(taper([[352, 300], [342, 370], [348, 430], [358, 480]], T ? 14 : 20, 5), { fill: '#b9bdc3', ...LS }),
        path(taper([[548, 300], [558, 370], [552, 430], [542, 480]], T ? 24 : 20, 5), { fill: '#b9bdc3', ...LS }),
        path(`M${410 + k},222 L${424 + k},190 L${450 + k},206 L${476 + k},190 L${490 + k},222 Z`, { fill: '#a8834c', ...LS }),
      ])
    },
    extras: (T) => {
      const pauldron = (x, y, rx, ry, rot) =>
        g([
          ell(x, y, rx, ry, { fill: '#a8834c', ...LS, transform: `rotate(${rot} ${x} ${y})` }),
          ell(x, y + 6, rx * 0.66, ry * 0.62, { fill: '#8a6a3a', ...LS, transform: `rotate(${rot} ${x} ${y})` }),
          circ(x - rx * 0.7, y + ry * 0.25, 5, { fill: C.line }),
          circ(x + rx * 0.7, y + ry * 0.25, 5, { fill: C.line }),
          circ(x, y - ry * 0.78, 5, { fill: C.line }),
        ])
      return g(
        T
          ? [pauldron(300, 612, 84, 52, -14), pauldron(716, 664, 124, 72, 16), swirl(330, 800, 1.2, '#a8834c'), swirl(560, 900, 1.2, '#a8834c', -1)]
          : [pauldron(232, 636, 100, 60, -18), pauldron(668, 636, 100, 60, 18), swirl(330, 800, 1.2, '#a8834c'), swirl(570, 800, 1.2, '#a8834c', -1), swirl(190, 1170, 1.5, '#a8834c'), swirl(710, 1170, 1.5, '#a8834c', -1)],
      )
    },
  },
]

for (const c of CHARS) {
  for (const expr of ['calm', 'alert', 'gentle']) {
    for (const pose of ['front', 'turn']) {
      reg(
        {
          assetId: `char-${c.dir}-${expr}-${pose}`,
          assetType: 'character',
          name: `${c.name}·${EXPR_NAME[expr]}·${POSE_NAME[pose]}`,
          description: `${c.desc}（${EXPR_NAME[expr]}表情，${POSE_NAME[pose]}姿态）`,
          file: `characters/${c.dir}/char-${c.dir}-${expr}-${pose}.svg`,
          width: 900,
          height: 1400,
          characterId: c.id,
        },
        buildHuman(c, expr, pose),
      )
    }
  }
}

/* ------------------------------------------------------------------ 玄霄：猫首狐身 */
const buildBeast = (expr, pose) => {
  const T = pose === 'turn'
  const e = { calm: { ear: 0, open: 1, slit: 5, mouth: 'closed' }, alert: { ear: 30, open: 0.55, slit: 3, mouth: 'fangs' }, gentle: { ear: 12, open: 0, slit: 0, mouth: 'smile' } }[expr]
  const W = '#e6e7ea'
  const W2 = '#f6f7f8'
  const G = '#d9a441'
  const D = makeDefs()
  const fur = (d, fill, extra) => path(d, { fill, ...LS, ...extra })
  const tailPts = T ? [[640, 1340], [820, 1200], [870, 960], [810, 740], [730, 640]] : [[600, 1380], [800, 1300], [850, 1050], [790, 800], [700, 700]]
  if (expr === 'alert') tailPts[tailPts.length - 1][1] -= 70
  const tail = g([fur(taper(tailPts, expr === 'alert' ? 310 : 270, 64), W), fur(taper(tailPts.slice(-2), expr === 'alert' ? 190 : 150, 60), G)])
  const body = T
    ? [
        fur('M330,1400 Q310,900 360,700 Q420,560 500,560 Q620,600 680,820 Q740,1100 720,1400 Z', W),
        fur('M560,620 Q660,700 700,900 Q740,1150 720,1400 L600,1400 Q620,1000 560,620 Z', G, { opacity: 0.75 }),
        fur('M372,1010 L364,1400 L446,1400 L454,1010 Z', W2),
        fur('M470,1020 L464,1400 L540,1400 L546,1020 Z', W2),
        path('M420,720 l18,36 l18,-26 l24,36 l24,-36 l18,26 l18,-36', { fill: 'none', stroke: '#c9ccd2', 'stroke-width': 4, 'stroke-linecap': 'round' }),
        fur('M320,580 Q300,480 370,430 L570,430 Q650,490 630,590 l-22,-12 l-10,44 l-32,-32 l-30,54 l-32,-42 l-30,42 l-32,-52 l-30,30 l-12,-42 Z', W2),
      ]
    : [
        fur('M300,1400 Q280,900 330,700 Q380,560 450,540 Q520,560 570,700 Q620,900 600,1400 Z', W),
        fur('M330,700 Q300,900 300,1400 L372,1400 Q362,900 392,720 Z', G, { opacity: 0.6 }),
        fur('M570,700 Q620,900 600,1400 L528,1400 Q538,900 508,720 Z', G, { opacity: 0.6 }),
        fur('M356,1010 L348,1400 L432,1400 L440,1010 Z', W2),
        fur('M460,1010 L468,1400 L552,1400 L544,1010 Z', W2),
        path('M390,700 l18,36 l18,-26 l24,36 l24,-36 l18,26 l18,-36', { fill: 'none', stroke: '#c9ccd2', 'stroke-width': 4, 'stroke-linecap': 'round' }),
        fur('M290,570 Q270,470 350,420 L550,420 Q630,470 610,570 l-20,-12 l-10,44 l-30,-32 l-30,52 l-30,-42 l-30,42 l-30,-52 l-30,32 l-10,-44 Z', W2),
      ]
  const ear = (pts, inner, bx, by, rot) =>
    g([poly(pts, { fill: W, ...LS }), poly(inner, { fill: '#b93226', opacity: 0.5 })], { transform: `rotate(${rot} ${bx} ${by})` })
  const ears = T
    ? [ear([[356, 250], [372, 120], [450, 208]], [[374, 236], [384, 152], [430, 208]], 403, 229, -e.ear * 0.8), ear([[592, 262], [572, 84], [478, 204]], [[580, 240], [566, 120], [500, 204]], 535, 233, e.ear)]
    : [ear([[318, 262], [336, 96], [436, 206]], [[338, 242], [348, 132], [410, 204]], 377, 234, -e.ear), ear([[582, 262], [564, 96], [464, 206]], [[562, 242], [552, 132], [490, 204]], 523, 234, e.ear)]
  const head = []
  head.push(ears.join(''))
  head.push(
    T
      ? [fur('M316,380 l-40,18 l30,16 l-30,24 l40,8 Z', W), fur('M606,372 l56,22 l-42,18 l44,32 l-58,8 Z', W), fur('M322,330 Q322,212 462,202 Q604,212 612,330 Q618,420 572,462 Q510,502 450,502 Q390,502 336,464 Q282,440 296,404 Q282,362 322,330 Z', W)]
      : [fur('M304,372 l-56,22 l42,18 l-44,32 l58,8 Z', W), fur('M596,372 l56,22 l-42,18 l44,32 l-58,8 Z', W), fur('M300,330 Q300,210 450,200 Q600,210 600,330 Q612,420 560,462 Q500,502 450,502 Q400,502 340,462 Q288,420 300,330 Z', W)],
  )
  const bx = T ? 430 : 450
  head.push(fur(`M${bx},214 q-18,34 0,70 q18,-36 0,-70 Z`, G))
  head.push(path(`M${bx - 60},240 q-20,14 -34,36 M${bx + 60},240 q20,14 34,36`, { fill: 'none', stroke: G, 'stroke-width': 7, 'stroke-linecap': 'round', opacity: 0.85 }))
  const eye = (ex, ey, w, side) => {
    if (e.open === 0) return path(`M${ex - w},${ey + 6} Q${ex},${ey - 20} ${ex + w},${ey + 6}`, { fill: 'none', stroke: C.line, 'stroke-width': 5, 'stroke-linecap': 'round' })
    const h = 22 * e.open
    const sl = expr === 'alert' ? 11 : 0
    const inner = ex - side * w
    const outer = ex + side * w
    const yin = ey + sl
    const yout = ey - sl * 0.4
    const parts = [
      path(`M${inner},${yin} Q${ex},${ey - h} ${outer},${yout} Q${ex},${ey + h * 0.8} ${inner},${yin} Z`, { fill: '#d9a441', stroke: C.line, 'stroke-width': 2.5 }),
      ell(ex, ey, e.slit, 15 * Math.max(0.6, e.open), { fill: '#17171b' }),
      circ(ex - 6, ey - 6, 4, { fill: '#ffffff' }),
      path(`M${inner - side * 3},${yin + 1} Q${ex},${ey - h - 4} ${outer + side * 3},${yout + 1}`, { fill: 'none', stroke: C.line, 'stroke-width': 5, 'stroke-linecap': 'round' }),
    ]
    if (expr === 'alert') parts.push(path(`M${inner - side * 6},${yin - 24} L${outer + side * 6},${yout - 34}`, { fill: 'none', stroke: C.line, 'stroke-width': 6, 'stroke-linecap': 'round' }))
    return g(parts)
  }
  head.push(T ? eye(372, 342, 26, -1) + eye(508, 342, 36, 1) : eye(388, 342, 34, -1) + eye(512, 342, 34, 1))
  const nx = T ? 418 : 450
  head.push(poly([[nx - 13, 396], [nx + 13, 396], [nx, 414]], { fill: '#b93226', ...LS }))
  if (e.mouth === 'fangs') {
    head.push(fur(`M${nx - 30},424 Q${nx},472 ${nx + 30},424 Q${nx},436 ${nx - 30},424 Z`, '#3a1512'))
    head.push(poly([[nx - 20, 428], [nx - 11, 430], [nx - 16, 448]], { fill: '#ffffff', stroke: C.line, 'stroke-width': 1.5 }))
    head.push(poly([[nx + 20, 428], [nx + 11, 430], [nx + 16, 448]], { fill: '#ffffff', stroke: C.line, 'stroke-width': 1.5 }))
  } else {
    const k = e.mouth === 'smile' ? 44 : 36
    const y2 = e.mouth === 'smile' ? 6 : 12
    head.push(path(`M${nx},414 q-10,24 -${k},${y2} M${nx},414 q10,24 ${k},${y2}`, { fill: 'none', stroke: C.line, 'stroke-width': 3, 'stroke-linecap': 'round' }))
  }
  const wx = T ? 372 : 400
  head.push(path(`M${wx},420 L${wx - 120},404 M${wx},432 L${wx - 116},440 M${wx + 100},420 L${wx + 220},404 M${wx + 100},432 L${wx + 216},440`, { fill: 'none', stroke: '#c9ccd2', 'stroke-width': 2.5, 'stroke-linecap': 'round' }))
  return doc(900, 1400, D.out(), [tail, body.join(''), head.join('')].join(''))
}

for (const expr of ['calm', 'alert', 'gentle']) {
  for (const pose of ['front', 'turn']) {
    reg(
      {
        assetId: `char-xuanxiao-${expr}-${pose}`,
        assetType: 'character',
        name: `玄霄·${EXPR_NAME[expr]}·${POSE_NAME[pose]}`,
        description: `猫首狐身、银白与秋金毛色的妖兽。（${EXPR_NAME[expr]}神态，${POSE_NAME[pose]}姿态）`,
        file: `characters/xuanxiao/char-xuanxiao-${expr}-${pose}.svg`,
        width: 900,
        height: 1400,
        characterId: 'xuanxiao',
      },
      buildBeast(expr, pose),
    )
  }
}

/* ================================================================ 世界图、封面、结局、UI */
reg(
  {
    assetId: 'world-fengguo-map',
    assetType: 'illustration',
    name: '枫国疆域示意',
    description: '枫国疆域示意：王城、宫城西北角的摘星台，以及城外的落枫山。',
    file: 'world/world-fengguo-map.svg',
    width: 1920,
    height: 1080,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('pp', 0, 0, 1, 1, [[0, '#f6eedc'], [1, '#e6d6b6']]) }))
    b.push(rect(36, 36, 1848, 1008, { fill: 'none', stroke: C.gold, 'stroke-width': 6 }))
    b.push(rect(54, 54, 1812, 972, { fill: 'none', stroke: C.line, 'stroke-width': 2, opacity: 0.6 }))
    b.push(leaf(92, 92, 34, 20, C.maple), leaf(1828, 92, 34, -20, C.maple), leaf(92, 988, 34, 160, C.maple), leaf(1828, 988, 34, 200, C.maple))
    // 河
    b.push(path(ribbon([[60, 830], [420, 800], [820, 850], [1220, 790], [1600, 830], [1860, 790]], [[60, 880], [420, 850], [820, 900], [1220, 840], [1600, 880], [1860, 840]]), { fill: '#bcd9d0', stroke: C.line, 'stroke-width': 2 }))
    // 落枫山
    b.push(g([ridge({ seed: 163, base: 360, amp: 230, n: 4, w: 700, bottom: 470, fill: '#bcc8c4' }), ridge({ seed: 161, base: 430, amp: 300, n: 5, w: 700, bottom: 470, fill: '#93a39e', stroke: 2 }), mist(D, 'm1', 400, 130, '#f3ead8', 0.9, 780)], { transform: 'translate(1150 0)' }))
    b.push(path('M1030,560 Q1150,540 1230,470 Q1310,400 1400,366', { fill: 'none', stroke: C.maple, 'stroke-width': 4, 'stroke-dasharray': '14 10', 'stroke-linecap': 'round' }))
    b.push(circ(1440, 250, 60, { fill: 'none', stroke: C.maple, 'stroke-width': 3, 'stroke-dasharray': '10 8' }))
    b.push(leaf(1440, 250, 42, 10, C.maple))
    // 王城
    let cren = 'M380,380'
    for (let x = 380; x < 1000; x += 40) cren += ' v-14 h24 v14'
    cren += ' L1000,760 L380,760 Z'
    b.push(path(cren, { fill: '#e2d4b4', ...LS }))
    for (const x of [520, 640, 760, 880]) b.push(ln(x, 400, x, 750, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.3 }))
    for (const y of [480, 560, 640, 700]) b.push(ln(400, y, 980, y, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.3 }))
    b.push(g([rect(970, 520, 60, 80, { fill: '#a53a2c', ...LS }), roof(1000, 468, 110, 50, { fill: '#3a3f48' })]))
    // 宫城与摘星台
    b.push(rect(410, 400, 300, 200, { fill: '#d6c6a2', ...LS }))
    b.push(hall({ x: 520, y: 570, w: 150, h: 52, roofH: 36, cols: 3, base: 0.1 }))
    b.push(hall({ x: 606, y: 476, w: 84, h: 30, roofH: 22, cols: 2, base: 0.1 }))
    b.push(g([rect(428, 444, 44, 70, { fill: '#b9ab90', ...LS }), rect(422, 436, 56, 10, { fill: '#a39479', ...LS }), roof(450, 404, 62, 30, { fill: '#69728a' })]))
    b.push(circ(450, 444, 64, { fill: 'none', stroke: C.maple, 'stroke-width': 3, 'stroke-dasharray': '10 8' }))
    b.push(ln(450, 380, 450, 262, { stroke: C.maple, 'stroke-width': 2.5, 'stroke-dasharray': '6 6' }))
    b.push(leaf(450, 236, 30, 0, C.maple))
    // 如意坊
    b.push(g([rect(820, 640, 80, 50, { fill: '#b79e7c', ...LS }), roof(860, 606, 100, 36, { fill: '#3a3f48' }), circ(860, 668, 9, { fill: '#7fb8a8', stroke: C.line, 'stroke-width': 1.5 })]))
    // 林木
    const woods = [[180, 430], [270, 300], [300, 660], [1120, 640], [1250, 720], [1560, 640], [1710, 560], [200, 240], [1080, 300]]
    woods.forEach(([x, y], i) => b.push(mapleTree({ x, y, s: 0.22, seed: 300 + i, cols: LEAF_DAY, blobs: 8 })))
    // 方位与题签（无字）
    b.push(g([poly([[230, 500], [246, 566], [312, 582], [246, 598], [230, 664], [214, 598], [148, 582], [214, 566]], { fill: C.gold, ...LS }), poly([[230, 500], [246, 566], [230, 582], [214, 566]], { fill: C.maple }), circ(230, 582, 8, { fill: C.paper, stroke: C.line, 'stroke-width': 2 })]))
    b.push(g([rect(120, 120, 220, 70, { fill: '#fbf4e2', ...LS }), rect(104, 110, 22, 90, { fill: '#d9c9a3', ...LS }), rect(334, 110, 22, 90, { fill: '#d9c9a3', ...LS }), rect(150, 140, 160, 6, { fill: C.line, opacity: 0.35 }), rect(150, 158, 110, 6, { fill: C.line, opacity: 0.25 })]))
    b.push(g([rect(1680, 880, 110, 110, { fill: C.maple, ...LS }), halfLeaf(1726, 935, 38, 0, C.paper)]))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'ui-paper-texture',
    assetType: 'ui',
    name: '宣纸纹理',
    description: '可平铺的宣纸底纹。',
    file: 'ui/ui-paper-texture.svg',
    width: 512,
    height: 512,
  },
  (() => {
    const D = makeDefs()
    const r = rng(201)
    const b = [rect(0, 0, 512, 512, { fill: '#f3ead8' })]
    for (let i = 0; i < 90; i++) {
      const x = 30 + r() * 452
      const y = 30 + r() * 452
      const len = 12 + r() * 40
      const a = r() * Math.PI
      b.push(ln(x - (Math.cos(a) * len) / 2, y - (Math.sin(a) * len) / 2, x + (Math.cos(a) * len) / 2, y + (Math.sin(a) * len) / 2, { stroke: i % 3 ? '#d9c9a6' : '#ffffff', 'stroke-width': 1 + r() * 1.2, opacity: 0.35 + r() * 0.3, 'stroke-linecap': 'round' }))
    }
    for (let i = 0; i < 26; i++) b.push(circ(34 + r() * 444, 34 + r() * 444, 2 + r() * 5, { fill: '#dccba6', opacity: 0.25 + r() * 0.25 }))
    return doc(512, 512, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'ui-nameplate',
    assetType: 'ui',
    name: '姓名牌底板',
    description: '暗金描边的姓名牌底板，两端缀枫叶。',
    file: 'ui/ui-nameplate.svg',
    width: 640,
    height: 96,
  },
  (() => {
    const D = makeDefs()
    const b = [
      rect(8, 12, 624, 72, { fill: D.lg('np', 0, 0, 0, 1, [[0, '#26262e'], [1, '#14141a']]), rx: 10, stroke: C.gold, 'stroke-width': 4 }),
      rect(19, 23, 602, 50, { fill: 'none', stroke: C.gold, 'stroke-width': 1.5, opacity: 0.7, rx: 6 }),
      leaf(48, 48, 17, 0, C.maple),
      leaf(592, 48, 17, 0, C.maple),
      path('M74,48 h36 M530,48 h36', { fill: 'none', stroke: C.gold, 'stroke-width': 2, opacity: 0.6 }),
    ]
    return doc(640, 96, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'ui-maple-corner',
    assetType: 'ui',
    name: '枫叶角花',
    description: '对话框与卡片使用的枫叶角花。',
    file: 'ui/ui-maple-corner.svg',
    width: 256,
    height: 256,
  },
  (() => {
    const D = makeDefs()
    const b = [
      path('M12,244 L12,12 L244,12', { fill: 'none', stroke: C.gold, 'stroke-width': 5, 'stroke-linejoin': 'round' }),
      path('M26,196 L26,26 L196,26', { fill: 'none', stroke: C.gold, 'stroke-width': 1.5, opacity: 0.7 }),
      swirl(118, 132, 0.8, C.gold),
      swirl(150, 78, 0.5, C.gold, -1),
      leaf(60, 60, 42, 10, C.maple),
      leaf(112, 48, 26, 60, '#d0503a'),
      leaf(48, 114, 26, -50, '#8f231c'),
      leaf(94, 98, 18, 120, '#e07a4f'),
    ]
    return doc(256, 256, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'cover-wusheng',
    assetType: 'chapter_cover',
    name: '无声之城',
    description: '满城无声，孤身立于长街的玄衣青年。',
    file: 'chapters/cover-wusheng.svg',
    width: 1920,
    height: 1080,
    chapterId: 'game-2',
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#ddd6c4'], [0.6, '#efe7d4'], [1, '#f3ead8']]) }))
    b.push(circ(960, 400, 460, { fill: D.rg('halo', 0.5, 0.5, 0.5, [[0, '#fff8e4', 0.9], [1, '#fff8e4', 0]]) }))
    b.push(circ(960, 400, 300, { fill: '#fbf3df', stroke: C.gold, 'stroke-width': 3 }))
    b.push(path('M300,300 q180,-60 360,-10 q200,40 420,-20 q-60,70 -300,60 q-260,10 -480,-30 Z', { fill: '#8b949a', opacity: 0.35 }))
    b.push(path('M1080,470 q220,-50 420,-6 q100,24 200,-10 q-60,60 -260,56 q-220,6 -360,-40 Z', { fill: '#8b949a', opacity: 0.3 }))
    const rows = [
      { y: 600, s: 0.5, roof: '#7a8088', wall: '#cfc7b4' },
      { y: 680, s: 0.72, roof: '#565c65', wall: '#c2b9a4' },
      { y: 780, s: 1.0, roof: '#33383f', wall: '#b3a891' },
    ]
    const r = rng(221)
    rows.forEach((row, ri) => {
      const out = []
      const w = 230 * row.s
      const h = 86 * row.s
      const step = w * 1.2
      for (let x = -40 + (ri % 2) * step * 0.5; x < 1960; x += step) {
        const jx = x + (r() - 0.5) * step * 0.2
        if (Math.abs(jx + w / 2 - 960) < w * 0.5) continue
        out.push(rect(jx, row.y - h, w, h, { fill: row.wall, ...LS }))
        out.push(rect(jx + w * 0.4, row.y - h * 0.7, w * 0.2, h * 0.7, { fill: '#4a3a32' }))
        out.push(roof(jx + w / 2, row.y - h - 48 * row.s, w * 1.16, 48 * row.s, { fill: row.roof }))
      }
      b.push(g(out))
      b.push(mist(D, 'mrow' + ri, row.y - 20, 60, '#f3ead8', 0.5))
    })
    b.push(rect(0, 780, 1920, 300, { fill: D.lg('gnd', 0, 0, 0, 1, [[0, '#cfc5b0'], [1, '#8f8672']]) }))
    b.push(poly([[900, 780], [1020, 780], [1140, 1080], [780, 1080]], { fill: '#e2d8c2', ...LS }))
    b.push(miniFigure({ x: 960, y: 770, s: 1.15 }))
    b.push(leaves({ seed: 31, n: 26, x0: 100, y0: 80, x1: 1820, y1: 760, size: 16, cols: LEAF_DAY }))
    b.push(leaves({ seed: 32, n: 20, x0: 0, y0: 800, x1: 1920, y1: 1060, size: 15, cols: LEAF_DAY, op: 0.9 }))
    b.push(rect(40, 40, 1840, 1000, { fill: 'none', stroke: C.gold, 'stroke-width': 6 }))
    b.push(rect(58, 58, 1804, 964, { fill: 'none', stroke: C.line, 'stroke-width': 2, opacity: 0.6 }))
    b.push(rect(1700, 110, 90, 380, { fill: C.maple, ...LS }))
    b.push(rect(1712, 122, 66, 356, { fill: 'none', stroke: C.gold, 'stroke-width': 2.5 }))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'ending-ruyi-lamp',
    assetType: 'ending',
    name: '结局·如意坊的灯亮到天明',
    description: '如意坊的青灯亮了一整夜，直到天边泛起晨光。',
    file: 'endings/ending-ruyi-lamp.svg',
    width: 1920,
    height: 1080,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#141a2e'], [0.42, '#2b3a5c'], [0.66, '#a97f6c'], [0.74, '#e8b98a'], [1, '#f3d9b0']]) }))
    const sr = rng(231)
    for (let i = 0; i < 40; i++) b.push(circ(sr() * 1920, sr() * 380, 1.2 + sr() * 2, { fill: '#eef2ee', opacity: 0.3 + sr() * 0.5 }))
    b.push(circ(1500, 780, 520, { fill: D.rg('dawn', 0.5, 0.5, 0.5, [[0, '#ffd9a0', 0.6], [1, '#ffd9a0', 0]]) }))
    b.push(hall({ x: 60, y: 770, w: 300, h: 110, roofH: 70, cols: 3, wall: '#2a2433', roofFill: '#1b2030', colFill: '#1b2030', door: '#15131c', base: 0.1 }))
    b.push(hall({ x: 1590, y: 770, w: 320, h: 110, roofH: 70, cols: 3, wall: '#2a2433', roofFill: '#1b2030', colFill: '#1b2030', door: '#15131c', base: 0.1 }))
    b.push(rect(0, 760, 1920, 320, { fill: D.lg('gnd', 0, 0, 0, 1, [[0, '#2a2228'], [1, '#15121a']]) }))
    for (let i = 0; i < 6; i++) b.push(ln(0, 790 + i * 50, 1920, 790 + i * 50, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.3 }))
    b.push(poly([[740, 770], [920, 770], [1010, 1080], [590, 1080]], { fill: '#ffd98a', opacity: 0.16 }))
    b.push(poly([[1340, 770], [1520, 770], [1640, 1080], [1240, 1080]], { fill: '#ffd98a', opacity: 0.16 }))
    // 门脸
    b.push(g([
      rect(700, 330, 860, 440, { fill: '#3a2a26', ...LS }),
      rect(700, 330, 860, 40, { fill: '#241a18', ...LS }),
      roof(1130, 170, 1000, 170, { fill: '#1c202b', tiles: 10 }),
      rect(1010, 450, 240, 320, { fill: '#2a1c18', ...LS }),
      ln(1130, 450, 1130, 770, { stroke: C.line, 'stroke-width': 3 }),
      circ(1112, 610, 8, { fill: C.gold }), circ(1148, 610, 8, { fill: C.gold }),
      rect(740, 470, 180, 210, { fill: D.lg('win', 0, 0, 0, 1, [[0, '#ffe3a0'], [1, '#f0a860']]), ...LS }),
      rect(1340, 470, 180, 210, { fill: D.lg('win2', 0, 0, 0, 1, [[0, '#ffe3a0'], [1, '#f0a860']]), ...LS }),
      rect(1010, 356, 240, 64, { fill: '#17171b', ...LS }),
      rect(1022, 368, 216, 40, { fill: 'none', stroke: C.gold, 'stroke-width': 3 }),
      rect(940, 770, 380, 26, { fill: '#3a3538', ...LS }),
      rect(900, 796, 460, 26, { fill: '#2f2b2e', ...LS }),
    ]))
    for (const x of [740, 1340]) {
      for (let i = 1; i < 3; i++) b.push(ln(x + i * 60, 470, x + i * 60, 680, { stroke: '#3a2a26', 'stroke-width': 6 }))
      for (let i = 1; i < 3; i++) b.push(ln(x, 470 + i * 70, x + 180, 470 + i * 70, { stroke: '#3a2a26', 'stroke-width': 6 }))
    }
    b.push(circ(830, 575, 260, { fill: D.rg('wg', 0.5, 0.5, 0.5, [[0, '#ffd98a', 0.35], [1, '#ffd98a', 0]]) }))
    b.push(circ(1430, 575, 260, { fill: D.rg('wg2', 0.5, 0.5, 0.5, [[0, '#ffd98a', 0.35], [1, '#ffd98a', 0]]) }))
    const lg2 = D.rg('lg', 0.5, 0.5, 0.5, [[0, '#9fe0cf', 0.7], [1, '#9fe0cf', 0]])
    for (const x of [965, 1295]) {
      b.push(circ(x, 468, 200, { fill: lg2 }))
      b.push(ln(x, 370, x, 420, { stroke: C.line, 'stroke-width': 3 }))
      b.push(lantern({ x, y: 468, w: 62, h: 84, fill: '#a8e0d2' }))
    }
    b.push(mapleTree({ x: 250, y: 800, s: 1.9, seed: 5, cols: LEAF_NIGHT, trunk: '#120f14', blobs: 24, spread: 150 }))
    b.push(leaves({ seed: 33, n: 26, x0: 0, y0: 790, x1: 1920, y1: 1060, size: 14, cols: ['#6a2b2b', '#7d3330', '#a34a35'], op: 0.85 }))
    b.push(vignette(D, 'vg', '#05060c', 0.55))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'ending-palace-return',
    assetType: 'ending',
    name: '结局·随侍卫回宫',
    description: '晨光里随侍卫回宫，宫门已在望。',
    file: 'endings/ending-palace-return.svg',
    width: 1920,
    height: 1080,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#f0d9b8'], [0.5, '#f6e6cc'], [1, '#f3ead8']]) }))
    b.push(circ(960, 560, 420, { fill: D.rg('sun', 0.5, 0.5, 0.5, [[0, '#fff3d6', 0.95], [1, '#fff3d6', 0]]) }))
    b.push(circ(960, 560, 130, { fill: '#fff8e4' }))
    b.push(ridge({ seed: 171, base: 470, amp: 150, n: 8, fill: '#e0d2bc' }))
    // 宫墙
    b.push(rect(0, 430, 1920, 340, { fill: D.lg('wall', 0, 0, 0, 1, [[0, '#a83b2d'], [1, '#872b21']]), ...LS }))
    b.push(rect(0, 396, 1920, 40, { fill: '#4a4f58', ...LS }))
    let tile = ''
    for (let x = 0; x < 1920; x += 40) tile += `M${x},436 q20,22 40,0 `
    b.push(path(tile, { fill: '#3a3f48', stroke: C.line, 'stroke-width': 1.5 }))
    // 宫门
    const gateCols = []
    for (let i = 0; i <= 4; i++) gateCols.push(rect(800 + i * 80 - 6, 240, 12, 120, { fill: '#7a1f1a', ...LS }))
    b.push(g([
      rect(720, 360, 480, 410, { fill: '#9c2a22', ...LS }),
      rect(800, 240, 320, 120, { fill: '#b8432f', ...LS }),
      gateCols.join(''),
      roof(960, 130, 540, 112, { fill: '#3a3f48', tiles: 8 }),
      rect(900, 268, 120, 46, { fill: '#17171b', ...LS }),
      rect(908, 276, 104, 30, { fill: 'none', stroke: C.gold, 'stroke-width': 2.5 }),
      path('M890,770 L890,600 Q960,536 1030,600 L1030,770 Z', { fill: D.lg('door', 0, 0, 0, 1, [[0, '#fff3d6'], [1, '#f0c890']]), ...LS }),
      rect(818, 600, 72, 170, { fill: '#7a1f1a', ...LS }),
      rect(1030, 600, 72, 170, { fill: '#7a1f1a', ...LS }),
      rect(690, 770, 540, 30, { fill: '#b9ab90', ...LS }),
    ]))
    for (const x of [818, 1030]) for (let r = 0; r < 4; r++) for (let c = 0; c < 2; c++) b.push(circ(x + 18 + c * 36, 624 + r * 38, 5, { fill: C.gold }))
    b.push(mapleTree({ x: 260, y: 780, s: 1.5, seed: 81, cols: LEAF_DAY, blobs: 20, spread: 140 }))
    b.push(mapleTree({ x: 1680, y: 780, s: 1.4, seed: 83, cols: LEAF_DAY, blobs: 20, spread: 140 }))
    b.push(rect(0, 770, 1920, 310, { fill: D.lg('gnd', 0, 0, 0, 1, [[0, '#cfc5b0'], [1, '#948a76']]) }))
    b.push(poly([[880, 770], [1040, 770], [1260, 1080], [660, 1080]], { fill: '#e2d8c2', ...LS }))
    for (let i = 0; i < 6; i++) b.push(ln(0, 800 + i * 50, 1920, 800 + i * 50, { stroke: C.line, 'stroke-width': 1.5, opacity: 0.25 }))
    // 侍卫与归人（背向观者，走向宫门）
    const guard = (x) =>
      g([
        miniFigure({ x, y: 770, s: 0.95, robe: '#5c6068', trim: '#a8834c', belt: '#a8834c', back: true }),
        ln(x + 86, 770, x + 86, 400, { stroke: C.line, 'stroke-width': 6, 'stroke-linecap': 'round' }),
        poly([[x + 76, 404], [x + 96, 404], [x + 86, 360]], { fill: '#d5dbe0', ...LS }),
      ])
    b.push(guard(700))
    b.push(guard(1220))
    b.push(miniFigure({ x: 960, y: 772, s: 1.05, back: true }))
    b.push(leaves({ seed: 34, n: 26, x0: 0, y0: 790, x1: 1920, y1: 1060, size: 14, cols: LEAF_DAY, op: 0.9 }))
    b.push(leaves({ seed: 35, n: 10, x0: 200, y0: 100, x1: 1720, y1: 600, size: 13, cols: LEAF_DAY }))
    b.push(vignette(D, 'vg', '#2a1a14', 0.35))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)

reg(
  {
    assetId: 'ending-night-luofeng',
    assetType: 'ending',
    name: '结局·独自夜探落枫山',
    description: '提灯独行，踏入夜色中的落枫山。',
    file: 'endings/ending-night-luofeng.svg',
    width: 1920,
    height: 1080,
  },
  (() => {
    const D = makeDefs()
    const b = []
    b.push(rect(0, 0, 1920, 1080, { fill: D.lg('sky', 0, 0, 0, 1, [[0, '#0c1120'], [0.55, '#1b2642'], [1, '#33425f']]) }))
    const sr = rng(241)
    for (let i = 0; i < 46; i++) b.push(circ(sr() * 1920, sr() * 420, 1.2 + sr() * 2, { fill: '#eef2ee', opacity: 0.4 + sr() * 0.5 }))
    b.push(circ(1380, 230, 210, { fill: D.rg('mg', 0.5, 0.5, 0.5, [[0, '#dfe6f2', 0.5], [1, '#dfe6f2', 0]]) }))
    b.push(circ(1380, 230, 84, { fill: '#f3ead8' }))
    b.push(ridge({ seed: 71, base: 560, amp: 330, n: 6, fill: '#232f4c' }))
    b.push(mist(D, 'm1', 470, 170, '#8fa2c4', 0.3))
    b.push(ridge({ seed: 73, base: 660, amp: 280, n: 5, fill: '#18213a' }))
    b.push(mist(D, 'm2', 600, 150, '#8fa2c4', 0.25))
    b.push(path('M-20,780 Q400,660 800,740 Q1300,830 1940,700 L1940,1080 L-20,1080 Z', { fill: '#111a2e', ...LS }))
    b.push(path(ribbon([[700, 1080], [700, 940], [860, 850], [960, 762]], [[1060, 1080], [900, 940], [1010, 850], [1040, 762]]), { fill: '#2b3856', ...LS }))
    b.push(mapleTree({ x: 230, y: 820, s: 1.7, seed: 41, cols: LEAF_NIGHT, trunk: '#0b0e18', blobs: 22, spread: 150 }))
    b.push(mapleTree({ x: 1700, y: 760, s: 1.5, seed: 43, cols: LEAF_NIGHT, trunk: '#0b0e18', blobs: 20, spread: 140 }))
    b.push(mapleTree({ x: 600, y: 760, s: 0.9, seed: 45, cols: LEAF_NIGHT, trunk: '#0b0e18' }))
    b.push(mapleTree({ x: 1340, y: 720, s: 0.8, seed: 47, cols: LEAF_NIGHT, trunk: '#0b0e18' }))
    b.push(mist(D, 'm3', 720, 130, '#8fa2c4', 0.22))
    // 提灯独行
    b.push(circ(1030, 620, 150, { fill: D.rg('lg', 0.5, 0.5, 0.5, [[0, '#ffd98a', 0.6], [1, '#ffd98a', 0]]) }))
    b.push(miniFigure({ x: 950, y: 770, s: 0.9 }))
    b.push(ln(1030, 600, 1030, 630, { stroke: C.line, 'stroke-width': 3 }))
    b.push(lantern({ x: 1030, y: 664, w: 44, h: 60, fill: '#ffcf6b', ribs: 3 }))
    b.push(leaves({ seed: 36, n: 12, x0: 100, y0: 760, x1: 1820, y1: 1040, size: 13, cols: ['#6a2b2b', '#7d3330'], op: 0.8 }))
    b.push(leaves({ seed: 37, n: 6, x0: 200, y0: 150, x1: 1700, y1: 640, size: 12, cols: ['#6a2b2b'], op: 0.7 }))
    b.push(vignette(D, 'vg', '#05070e', 0.6))
    return doc(1920, 1080, D.out(), b.join(''))
  })(),
)


/* ================================================================ 第三章《摘星台的琴》新增 AI 位图（登记在 raster-assets.json，不产出 SVG） */
reg(
  {
    assetId: 'bg-tingyu-night',
    assetType: 'background',
    name: '听雨殿·夜',
    description: '听雨殿内室，窗外月夜红枫，月光落在案上，案上一封无署名的信笺与一盏烛火，清冷幽静。',
    file: 'backgrounds/bg-tingyu-night.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-tingyu-night',
  },
  '',
)
reg(
  {
    assetId: 'bg-zhaixing-qinroom',
    assetType: 'background',
    name: '摘星台琴室',
    description: '尘封十二年的琴室：中央长案覆着厚厚的白布，腐朽的门半掩，晨光从破窗斜入，灰尘在光里浮动。',
    file: 'backgrounds/bg-zhaixing-qinroom.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-zhaixing-qinroom',
  },
  '',
)
reg(
  {
    assetId: 'bg-luofeng-altar',
    assetType: 'background',
    name: '落枫山祭坛',
    description: '雾气弥漫的山间石台，四周七根刻有不同符文的石柱，正中一座无字石碑，地面湿润，远处三棵并排的枯树。',
    file: 'backgrounds/bg-luofeng-altar.svg',
    width: 1920,
    height: 1080,
    sceneId: 'scene-luofeng-altar',
  },
  '',
)
reg(
  {
    assetId: 'ill-qin-unveil',
    assetType: 'illustration',
    name: '掀开白布的古琴',
    description: '晨光里的琴室长案，白布掀开一旁，七弦古琴完好静卧，琴身内侧浮现一道暗红色的半片枫叶纹路。',
    file: 'illustrations/ill-qin-unveil.svg',
    width: 1920,
    height: 1080,
  },
  '',
)
reg(
  {
    assetId: 'ill-xuanxiao-vision',
    assetType: 'illustration',
    name: '十二年前的幻象',
    description: '火光、宫墙、满地鲜血；黑甲士兵跪在祭坛前，祭坛中央一人弹琴；远处面容模糊的女人侧首回望，只有一双眼睛清晰。',
    file: 'illustrations/ill-xuanxiao-vision.svg',
    width: 1920,
    height: 1080,
  },
  '',
)
reg(
  {
    assetId: 'ill-ruokui-string',
    assetType: 'illustration',
    name: '断琴弦与红绳',
    description: '如意坊柜台上的尘封木盒，断开的琴弦握在女子手心，手腕上断开的红绳重新亮起微光。',
    file: 'illustrations/ill-ruokui-string.svg',
    width: 1920,
    height: 1080,
  },
  '',
)
reg(
  {
    assetId: 'ill-stone-gate-open',
    assetType: 'illustration',
    name: '缓缓开启的石门',
    description: '落枫山深处沉睡十二年的石门缓缓开启，门缝透出幽光，藤蔓与雾气缠绕，不画门后之物。',
    file: 'illustrations/ill-stone-gate-open.svg',
    width: 1920,
    height: 1080,
  },
  '',
)
reg(
  {
    assetId: 'char-xuanxiao-human-calm-front',
    assetType: 'character',
    name: '玄霄（人形）·平静·正面',
    description: '人形玄霄：身材高大的男人，破旧黑袍，花白头发，右脸一道从眉骨延伸到下颌的伤疤，左手黑色护腕刻着半片枫叶。（平静表情，正面姿态）',
    file: 'characters/xuanxiao-human/char-xuanxiao-human-calm-front.svg',
    width: 900,
    height: 1400,
    characterId: 'xuanxiao',
  },
  '',
)
reg(
  {
    assetId: 'char-xuanxiao-human-alert-front',
    assetType: 'character',
    name: '玄霄（人形）·警觉·正面',
    description: '人形玄霄：身材高大的男人，破旧黑袍，花白头发，右脸一道从眉骨延伸到下颌的伤疤，左手黑色护腕刻着半片枫叶。（警觉表情，正面姿态）',
    file: 'characters/xuanxiao-human/char-xuanxiao-human-alert-front.svg',
    width: 900,
    height: 1400,
    characterId: 'xuanxiao',
  },
  '',
)
reg(
  {
    assetId: 'char-xuanxiao-human-alert-turn',
    assetType: 'character',
    name: '玄霄（人形）·警觉·四分之三侧身',
    description: '人形玄霄：身材高大的男人，破旧黑袍，花白头发，右脸一道从眉骨延伸到下颌的伤疤，左手黑色护腕刻着半片枫叶。（警觉表情，四分之三侧身姿态）',
    file: 'characters/xuanxiao-human/char-xuanxiao-human-alert-turn.svg',
    width: 900,
    height: 1400,
    characterId: 'xuanxiao',
  },
  '',
)
reg(
  {
    assetId: 'ending-qin-echo',
    assetType: 'ending',
    name: '结局·琴音已响',
    description: '如意坊门前，月白衣裙、腕系红绳的女子与灰白长袍、须发皆白、手持拂尘的老者对峙；远处王城枫树静止，钟楼轮廓。',
    file: 'endings/ending-qin-echo.svg',
    width: 1920,
    height: 1080,
  },
  '',
)
reg(
  {
    assetId: 'ending-gate-opens',
    assetType: 'ending',
    name: '结局·石门之前',
    description: '落枫山深处石门开启，门缝幽光，雾气弥漫，画面中不出现人影。',
    file: 'endings/ending-gate-opens.svg',
    width: 1920,
    height: 1080,
  },
  '',
)
reg(
  {
    assetId: 'ending-sealed-terrace',
    assetType: 'ending',
    name: '结局·封锁的摘星台',
    description: '摘星台外侍卫列队封锁，琴室门口披素色斗篷女子的背影，案上古琴七弦微震。',
    file: 'endings/ending-sealed-terrace.svg',
    width: 1920,
    height: 1080,
  },
  '',
)
reg(
  {
    assetId: 'cover-zhaixing',
    assetType: 'chapter_cover',
    name: '摘星台的琴',
    description: '摘星台高台与琴室，台上长案与古琴，晨雾与红枫。',
    file: 'chapters/cover-zhaixing.svg',
    width: 1920,
    height: 1080,
    chapterId: 'game-3',
  },
  '',
)

/* ================================================================ 对决野怪（AI 位图，登记在 raster-assets.json，不产出 SVG）
   与人物立绘同为 900×1400 透明底，但取景是全身像（底部贴齐画布下沿），供对决舞台使用。 */
reg(
  {
    assetId: 'char-shadow-assassin',
    assetType: 'character',
    name: '黑影刺客',
    description: '落枫山伏击的黑影：深色长袍、发髻、蒙面，手持短刀，袍角带黑气。（对决对手，全身，面朝左）',
    file: 'characters/shadow/char-shadow-assassin.svg',
    width: 900,
    height: 1400,
  },
  '',
)
reg(
  {
    assetId: 'char-yaoguai-beast',
    assetType: 'character',
    name: '落枫山妖兽',
    description: '落枫山的妖兽：炭黑皮毛、赤红眼睛、长尾，肩头缠绕黑气，毛间夹着红枫。（对决对手，全身，面朝左）',
    file: 'characters/yaoguai/char-yaoguai-beast.svg',
    width: 900,
    height: 1400,
  },
  '',
)

// @@ASSETS-END@@

/* ------------------------------------------------------------------ 清单与输出 */
function webpSize(buf) {
  if (buf.toString('ascii', 8, 12) !== 'WEBP') throw new Error('not webp')
  const chunk = buf.toString('ascii', 12, 16)
  if (chunk === 'VP8X') return [1 + buf.readUIntLE(24, 3), 1 + buf.readUIntLE(27, 3)]
  if (chunk === 'VP8 ') return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff]
  if (chunk === 'VP8L') {
    const b = buf.readUInt32LE(21)
    return [(b & 0x3fff) + 1, ((b >> 14) & 0x3fff) + 1]
  }
  throw new Error('unknown webp chunk ' + chunk)
}

const PHOTOS = [
  ['photo-char-li-junying', 'character', 'images/characters/li-junying.webp', '李俊颖（AI 立绘）', '已发布的 AI 立绘：玄衣金带的青年皇子。', 'li-junying'],
  ['photo-char-ruokui', 'character', 'images/characters/ruokui.webp', '若葵（AI 立绘）', '已发布的 AI 立绘：月白衣裙、提青灯的如意坊主人。', 'ruokui'],
  ['photo-char-xuanxiao', 'character', 'images/characters/xuanxiao.webp', '玄霄（AI 立绘）', '已发布的 AI 立绘：猫首狐身、银白与秋金毛色的妖兽。', 'xuanxiao'],
  ['photo-char-xiao-ruyu', 'character', 'images/characters/xiao-ruyu.webp', '萧如玉（AI 立绘）', '已发布的 AI 立绘：月白玉色衣袍的端庄王后。', 'xiao-ruyu'],
  ['photo-char-mi-linna', 'character', 'images/characters/mi-linna.webp', '芈琳娜（AI 立绘）', '已发布的 AI 立绘：金红宫装、金饰繁复的强势王后。', 'mi-linna'],
  ['photo-char-li-ye', 'character', 'images/characters/li-ye.webp', '李烨（AI 立绘）', '已发布的 AI 立绘：玄金礼服、鬓边白发的中年君王。', 'li-ye'],
  ['photo-char-cang', 'character', 'images/characters/cang.webp', '苍（AI 立绘）', '已发布的 AI 立绘：黑金铠甲、竖瞳的虎妖。', 'cang'],
  ['photo-char-lie', 'character', 'images/characters/lie.webp', '烈（AI 立绘）', '已发布的 AI 立绘：墨黑衣袍、琥珀色眼睛的妖王。', 'lie'],
  ['photo-scene-chapter-01-cover', 'chapter_cover', 'images/scenes/chapter-01-cover.webp', '第一章封面（AI 图）', '已发布的 AI 场景图：第一章封面。', undefined],
  ['photo-scene-falling-maple-mountain', 'background', 'images/scenes/falling-maple-mountain.webp', '落枫山（AI 场景）', '已发布的 AI 场景图：落枫山。', undefined],
  ['photo-scene-home-maple', 'background', 'images/scenes/home-maple.webp', '枫国旧居（AI 场景）', '已发布的 AI 场景图：枫国旧居。', undefined],
  ['photo-scene-ruyi-workshop', 'background', 'images/scenes/ruyi-workshop.webp', '如意坊（AI 场景）', '已发布的 AI 场景图：如意坊。', undefined],
  ['photo-scene-tingyu-palace', 'background', 'images/scenes/tingyu-palace.webp', '听雨殿（AI 场景）', '已发布的 AI 场景图：听雨殿。', undefined],
]

function main() {
  const manifestAssets = []
  const problems = []
  for (const a of ASSETS) {
    if (a.raster) {
      // AI 位图：只登记，不产出；尺寸直接从 webp 文件头读取
      const file = a.file.replace(/\.svg$/, '.webp')
      const abs = join(OUT_DIR, file)
      if (!existsSync(abs)) {
        problems.push(`missing raster ${file}`)
        continue
      }
      const buf = readFileSync(abs)
      const [width, height] = webpSize(buf)
      const limit = a.assetType === 'character' ? 300000 : 500000
      if (buf.length > limit) problems.push(`${file} ${buf.length}B > ${limit}B`)
      manifestAssets.push({
        assetId: a.assetId,
        assetType: a.assetType,
        name: a.name,
        description: a.description,
        filePath: `game-assets/${file}`,
        width,
        height,
        version: a.raster.version ?? 2,
        status: 'approved',
        ...(a.characterId ? { characterId: a.characterId } : {}),
        ...(a.sceneId ? { sceneId: a.sceneId } : {}),
        storyId: STORY_ID,
        ...(a.chapterId ? { chapterId: a.chapterId } : {}),
      })
      continue
    }
    const abs = join(OUT_DIR, a.file)
    mkdirSync(dirname(abs), { recursive: true })
    writeFileSync(abs, a.svg)
    const bytes = Buffer.byteLength(a.svg)
    const limit = a.assetType === 'character' ? 25000 : a.assetType === 'item' || a.assetType === 'clue' ? 20000 : a.assetType === 'ui' ? 20000 : 60000
    if (bytes > limit) problems.push(`${a.file} ${bytes}B > ${limit}B`)
    manifestAssets.push({
      assetId: a.assetId,
      assetType: a.assetType,
      name: a.name,
      description: a.description,
      filePath: `game-assets/${a.file}`,
      width: a.width,
      height: a.height,
      version: 1,
      status: 'approved',
      ...(a.characterId ? { characterId: a.characterId } : {}),
      ...(a.sceneId ? { sceneId: a.sceneId } : {}),
      storyId: STORY_ID,
      ...(a.chapterId ? { chapterId: a.chapterId } : {}),
    })
  }
  for (const [assetId, assetType, filePath, name, description, characterId] of PHOTOS) {
    const abs = join(ROOT, 'public', filePath)
    if (!existsSync(abs)) {
      problems.push(`missing photo ${filePath}`)
      continue
    }
    const [width, height] = webpSize(readFileSync(abs))
    manifestAssets.push({
      assetId,
      assetType,
      name,
      description,
      filePath,
      width,
      height,
      version: 1,
      status: 'published',
      ...(characterId ? { characterId } : {}),
      storyId: STORY_ID,
    })
  }
  const manifest = { manifestVersion: 1, generatedAt: new Date().toISOString(), assets: manifestAssets }
  mkdirSync(dirname(MANIFEST_PATH), { recursive: true })
  writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2) + '\n')
  const byType = {}
  for (const a of manifestAssets) byType[a.assetType] = (byType[a.assetType] || 0) + 1
  const rasterCount = ASSETS.filter((a) => a.raster).length
  console.log(`generated ${ASSETS.length - rasterCount} svg, registered ${rasterCount} raster, manifest ${manifestAssets.length} assets`, JSON.stringify(byType))
  if (problems.length) console.log('PROBLEMS:\n' + problems.join('\n'))
}

main()
