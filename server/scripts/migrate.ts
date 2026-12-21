/**
 * 独立迁移脚本（平台禁止部署期迁移，必须单独执行）。
 * 用法：
 *   DATABASE_URL=postgres://... npx tsx server/scripts/migrate.ts
 *   npx tsx server/scripts/migrate.ts --pglite [数据目录]   # 本地模拟库，仅用于验证
 */
import path from 'node:path'
import { loadConfig } from '../src/config'
import { createPgDatabase } from '../src/database/client'
import { createPgliteDatabase } from '../src/database/pglite'
import { runMigrations } from '../src/database/migrator'
import type { Database } from '../src/database/client'

const args = process.argv.slice(2)
const pgliteFlag = args.indexOf('--pglite')

async function main() {
  let db: Database
  if (pgliteFlag >= 0) {
    const dir = args[pgliteFlag + 1] && !args[pgliteFlag + 1].startsWith('--')
      ? path.resolve(args[pgliteFlag + 1])
      : path.resolve(process.env.TMPDIR ?? '/tmp', 'qf-game-pglite')
    console.log(`使用本地模拟数据库（PGlite）：${dir}`)
    db = await createPgliteDatabase(dir)
  } else {
    const config = loadConfig()
    if (!config.DATABASE_URL) throw new Error('缺少 DATABASE_URL（或使用 --pglite 做本地模拟）')
    db = createPgDatabase(config)
  }

  try {
    const outcome = await runMigrations(db)
    console.log(`已应用：${outcome.applied.length ? outcome.applied.join(', ') : '无'}`)
    console.log(`已跳过：${outcome.skipped.length ? outcome.skipped.join(', ') : '无'}`)
  } finally {
    await db.close()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
