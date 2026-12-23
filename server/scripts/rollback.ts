/**
 * 独立回滚脚本：只允许回滚最新的一个已应用迁移（平台禁止部署期迁移/回滚，必须单独执行）。
 * 用法：
 *   DATABASE_URL=postgres://... npx tsx server/scripts/rollback.ts
 *   npx tsx server/scripts/rollback.ts --version 0003_historical_events.sql
 *   npx tsx server/scripts/rollback.ts --pglite [数据目录] --version 0003_historical_events.sql
 */
import path from 'node:path'
import { loadConfig } from '../src/config'
import { createPgDatabase } from '../src/database/client'
import { createPgliteDatabase } from '../src/database/pglite'
import { rollbackMigration } from '../src/database/migrator'
import type { Database } from '../src/database/client'

const args = process.argv.slice(2)
const pgliteFlag = args.indexOf('--pglite')
const versionFlag = args.indexOf('--version')

function explicitVersion(): string | undefined {
  if (versionFlag < 0) return undefined
  const value = args[versionFlag + 1]
  if (!value || value.startsWith('--')) throw new Error('--version 需要提供迁移文件名')
  return value
}

async function latestApplied(db: Database): Promise<string> {
  const tableCheck = await db.query<{ present: string | null }>(`SELECT to_regclass('schema_migrations') AS present`)
  if (!tableCheck.rows[0]?.present) throw new Error('没有可回滚的已应用迁移')
  const { rows } = await db.query<{ version: string }>(
    'SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1',
  )
  if (!rows[0]) throw new Error('没有可回滚的已应用迁移')
  return rows[0].version
}

async function main() {
  const version = explicitVersion()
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
    const target = version ?? (await latestApplied(db))
    const outcome = await rollbackMigration(db, target)
    console.log(`已回滚：${outcome.rolledBack}`)
    console.log(`剩余已应用：${outcome.remaining.length ? outcome.remaining.join(', ') : '无'}`)
  } finally {
    await db.close()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
