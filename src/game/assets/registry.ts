import { asset } from '../../lib/asset'
import manifestJson from './manifest.json'
import { isPlayableAsset } from './types'
import type { AssetManifest, GameAsset, GameAssetType } from './types'

/**
 * 资产注册表：assetId → 图片。
 * - 打包清单是基线（本地模式直接可用）；
 * - HTTP 模式下可用服务端清单覆盖（setRemoteAssets），服务端同样只返回 approved / published。
 * 剧情节点只给出 assetId，路径永远由这里解析。
 */
const bundled = (manifestJson as unknown as AssetManifest).assets ?? []
let remote: GameAsset[] | null = null

export function setRemoteAssets(list: GameAsset[] | null): void {
  remote = list && list.length > 0 ? list : null
}

const all = (): GameAsset[] => remote ?? bundled

const index = (): Map<string, GameAsset> => new Map(all().map((a) => [a.assetId, a]))

export function getAsset(assetId: string | undefined | null): GameAsset | undefined {
  if (!assetId) return undefined
  return index().get(assetId)
}

/** 只有 approved / published 资产可以进入正式剧情 */
export function getPlayableAsset(assetId: string | undefined | null): GameAsset | undefined {
  const found = getAsset(assetId)
  return isPlayableAsset(found) ? found : undefined
}

export function resolveAssetUrl(assetId: string | undefined | null): string | null {
  const found = getPlayableAsset(assetId)
  return found ? asset(found.filePath) : null
}

export function resolveAssetAlt(assetId: string | undefined | null, fallback = ''): string {
  const found = getPlayableAsset(assetId)
  return found ? found.name : fallback
}

export function listAssets(type?: GameAssetType): GameAsset[] {
  return all().filter((a) => !type || a.assetType === type)
}

/** 资产缺失检测：返回引用了但没有可用资产的 assetId */
export function findMissingAssets(assetIds: (string | undefined | null)[]): string[] {
  const missing = new Set<string>()
  for (const id of assetIds) {
    if (id && !getPlayableAsset(id)) missing.add(id)
  }
  return [...missing]
}

const loaded = new Set<string>()
const inflight = new Map<string, Promise<void>>()

/** 预加载：同一 URL 只加载一次；失败不抛错（界面有降级展示） */
export function preloadAssets(urls: (string | null | undefined)[]): Promise<void> {
  const tasks: Promise<void>[] = []
  for (const url of urls) {
    if (!url || loaded.has(url)) continue
    const existing = inflight.get(url)
    if (existing) {
      tasks.push(existing)
      continue
    }
    const task = new Promise<void>((resolve) => {
      const img = new Image()
      img.decoding = 'async'
      img.onload = () => {
        loaded.add(url)
        inflight.delete(url)
        resolve()
      }
      img.onerror = () => {
        inflight.delete(url)
        resolve()
      }
      img.src = url
    })
    inflight.set(url, task)
    tasks.push(task)
  }
  return Promise.all(tasks).then(() => undefined)
}

export function isAssetLoaded(url: string | null | undefined): boolean {
  return !!url && loaded.has(url)
}
