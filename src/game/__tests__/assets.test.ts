/**
 * 资产一致性：清单、磁盘文件与源码引用三方对齐。
 * 剧情节点只引用 assetId，路径由注册表解析——一旦三者错位就会变成破图。
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import manifestJson from '../assets/manifest.json'
import { findMissingAssets, getPlayableAsset, listAssets } from '../assets/registry'
import type { AssetManifest } from '../assets/types'

const ROOT = resolve(process.cwd())
const PUBLIC_DIR = join(ROOT, 'public')
const manifest = manifestJson as unknown as AssetManifest
const assets = manifest.assets ?? []

const walk = (dir: string, out: string[] = []): string[] => {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) walk(full, out)
    else out.push(full)
  }
  return out
}

describe('资产清单', () => {
  it('assetId 不重复', () => {
    const ids = assets.map((a) => a.assetId)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('每个资产的 filePath 在磁盘上都存在', () => {
    const missing = assets.filter((a) => !existsSync(join(PUBLIC_DIR, a.filePath))).map((a) => a.assetId)
    expect(missing).toEqual([])
  })

  it('磁盘上的 game-assets 文件都已登记（没有漏网的资源）', () => {
    const registered = new Set(assets.map((a) => a.filePath))
    const onDisk = walk(join(PUBLIC_DIR, 'game-assets')).map((f) => relative(PUBLIC_DIR, f))
    const orphans = onDisk.filter((f) => !registered.has(f))
    expect(orphans).toEqual([])
  })

  it('全部资产都是可播放状态（approved / published）', () => {
    const blocked = assets.filter((a) => a.status !== 'approved' && a.status !== 'published').map((a) => a.assetId)
    expect(blocked).toEqual([])
  })

  it('六位角色的 6 张立绘变体齐全', () => {
    const dirs = ['lijunying', 'liye', 'milinna', 'ruokui', 'xiaoruyu', 'xuanxiao']
    const exprs = ['calm', 'alert', 'gentle']
    const poses = ['front', 'turn']
    const expected: string[] = []
    for (const d of dirs) for (const e of exprs) for (const p of poses) expected.push(`char-${d}-${e}-${p}`)
    const missing = expected.filter((id) => !getPlayableAsset(id))
    expect(missing).toEqual([])
    expect(expected).toHaveLength(36)
  })
})

describe('资产引用', () => {
  it('源码里出现的 assetId 都已登记且可播放', () => {
    const files = walk(join(ROOT, 'src')).filter((f) => /\.(ts|tsx)$/.test(f))
    const fieldRe = /(?:assetId|coverAssetId|illustrationAssetId|background)\s*:\s*'([^']+)'/g
    const referenced = new Set<string>()
    for (const f of files) {
      const text = readFileSync(f, 'utf8')
      for (const m of text.matchAll(fieldRe)) referenced.add(m[1])
    }
    expect(referenced.size).toBeGreaterThan(0)
    expect(findMissingAssets([...referenced])).toEqual([])
  })

  it('站点图片路径都指向真实文件（测试夹具里的假路径不算站点引用）', () => {
    const files = walk(join(ROOT, 'src')).filter(
      (f) => /\.(ts|tsx)$/.test(f) && !f.split(sep).includes('__tests__'),
    )
    const broken: string[] = []
    for (const f of files) {
      const text = readFileSync(f, 'utf8')
      for (const m of text.matchAll(/['"`]((?:images|game-assets)\/[A-Za-z0-9._\/-]+\.(?:webp|png|jpg|svg))['"`]/g)) {
        if (!existsSync(join(PUBLIC_DIR, m[1]))) broken.push(m[1])
      }
    }
    expect(broken).toEqual([])
  })

  it('注册表可按类型列出资产', () => {
    expect(listAssets('background').length).toBeGreaterThan(0)
    expect(listAssets('character').length).toBeGreaterThan(0)
    expect(listAssets('ending').length).toBeGreaterThan(0)
  })
})
