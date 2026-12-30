/**
 * 构建期种子导出：把前端硬编码内容 dump 成 JSON，供无人值守环境
 * （server/src/index-pglite.ts，云端没有 vite/tsx）启动时灌库。
 * 与 seed.ts 同源同数据（loadFrontendContent），保证逐条一致。
 * 用法：npx tsx server/scripts/dumpSeedContent.ts [输出路径，默认 seed-content.json]
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { loadFrontendContent } from './loadContent'

const out = path.resolve(process.argv[2] ?? 'seed-content.json')

const content = await loadFrontendContent()
await mkdir(path.dirname(out), { recursive: true })
await writeFile(out, JSON.stringify(content))
console.log(`种子内容已导出：${out}（${JSON.stringify(Object.fromEntries(Object.entries(content).map(([k, v]) => [k, Array.isArray(v) ? v.length : 0])))}）`)
