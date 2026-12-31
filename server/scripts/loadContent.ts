/**
 * 读取前端硬编码内容（catalog、characters、剧情章节、资产清单、商品目录）。
 * 通过 Vite 的 SSR 加载器读取同一份 TS 模块，保证与前端逐条一致；
 * 服务端代码不静态 import 前端模块（?raw 等导入只有 Vite 能解析）。
 */
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { SeedAsset, SeedContent, SeedStoryChapter } from '../src/database/seedContent'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** 资产清单：文件不存在或没有 assets 字段时按空清单处理 */
async function loadManifest(): Promise<SeedAsset[]> {
  try {
    const raw = await readFile(path.join(root, 'src/game/assets/manifest.json'), 'utf8')
    const parsed = JSON.parse(raw) as { assets?: SeedAsset[] }
    return Array.isArray(parsed.assets) ? parsed.assets : []
  } catch (err) {
    if ((err as { code?: string }).code === 'ENOENT') return []
    throw err
  }
}

export async function loadFrontendContent(): Promise<SeedContent> {
  const { createServer } = await import('vite')
  const vite = await createServer({
    root,
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
    logLevel: 'error',
  })
  try {
    const catalog = (await vite.ssrLoadModule('/src/game/content/catalog.ts')) as Record<string, unknown>
    const characters = (await vite.ssrLoadModule('/src/data/characters.ts')) as { characters: unknown[] }
    const story = (await vite.ssrLoadModule('/src/game/content/story/index.ts')) as { storyChapters?: unknown[] }
    const history = (await vite.ssrLoadModule('/src/data/historicalEvents.ts')) as { historicalEvents?: unknown[] }
    const commerce = (await vite.ssrLoadModule('/src/game/content/products.ts')) as { products?: unknown[] }
    return {
      chapters: catalog.gameChapters as SeedContent['chapters'],
      scenes: catalog.scenes as SeedContent['scenes'],
      characters: characters.characters as SeedContent['characters'],
      clues: catalog.clues as SeedContent['clues'],
      endings: catalog.endings as SeedContent['endings'],
      skills: catalog.skillCatalog as SeedContent['skills'],
      pendingPlaceholders: catalog.pendingPlaceholders as SeedContent['pendingPlaceholders'],
      storyChapters: (story.storyChapters ?? []) as SeedStoryChapter[],
      assets: await loadManifest(),
      historicalEvents: (history.historicalEvents ?? []) as SeedContent['historicalEvents'],
      products: (commerce.products ?? []) as SeedContent['products'],
    }
  } finally {
    await vite.close()
  }
}
