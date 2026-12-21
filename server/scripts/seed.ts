/**
 * 内容种子脚本：把前端硬编码内容（catalog.ts、characters.ts、剧情章节、资产清单）灌入数据库。
 * 通过 Vite 的 SSR 加载器读取同一份 TS 模块，保证与前端逐条一致。
 * 用法：
 *   DATABASE_URL=postgres://... npx tsx server/scripts/seed.ts
 *   npx tsx server/scripts/seed.ts --pglite [数据目录]
 */
import path from 'node:path'
import { loadConfig } from '../src/config'
import { createPgDatabase } from '../src/database/client'
import { createPgliteDatabase } from '../src/database/pglite'
import { seedContent } from '../src/database/seedContent'
import type { Database } from '../src/database/client'
import { loadFrontendContent } from './loadContent'

const args = process.argv.slice(2)
const pgliteFlag = args.indexOf('--pglite')

async function main() {
  let db: Database
  if (pgliteFlag >= 0) {
    const dir = args[pgliteFlag + 1] && !args[pgliteFlag + 1].startsWith('--')
      ? path.resolve(args[pgliteFlag + 1])
      : path.resolve(process.env.TMPDIR ?? '/tmp', 'qf-game-pglite')
    db = await createPgliteDatabase(dir)
  } else {
    const config = loadConfig()
    if (!config.DATABASE_URL) throw new Error('缺少 DATABASE_URL（或使用 --pglite 做本地模拟）')
    db = createPgDatabase(config)
  }

  try {
    const content = await loadFrontendContent()
    const counts = await db.withTransaction((tx) => seedContent(tx, content))
    console.log(`种子完成：${JSON.stringify(counts)}`)
  } finally {
    await db.close()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
