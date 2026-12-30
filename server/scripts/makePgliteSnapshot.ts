/**
 * 构建期生成 PGlite 数据快照：迁移 + 内容种子一次性做完，
 * 无人值守环境启动时直接复制快照到 DATA_DIR，不在启动期灌库
 * （种子事务会让 wasm 内存瞬间冲高，在 1GB 实例上有 OOM 风险）。
 * 用法：npx tsx server/scripts/makePgliteSnapshot.ts [输出目录] [迁移目录]
 */
import { rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { createPgliteDatabase } from '../src/database/pglite'
import { runMigrations } from '../src/database/migrator'
import { seedContent } from '../src/database/seedContent'

const outDir = path.resolve(process.argv[2] ?? 'build/pglite-snapshot')
const migrationsDir = path.resolve(process.argv[3] ?? 'server/migrations')
const seedPath = process.env.SEED_JSON ?? path.resolve('build/seed-content.json')

rmSync(outDir, { recursive: true, force: true })
const db = await createPgliteDatabase(outDir)
try {
  const migrations = await runMigrations(db, migrationsDir)
  const content = JSON.parse(await readFile(seedPath, 'utf8'))
  const counts = await db.withTransaction((tx) => seedContent(tx, content))
  console.log(
    `快照完成：${outDir}（迁移 ${migrations.applied.length} 个，种子 ${JSON.stringify(counts)}）`,
  )
} finally {
  await db.close()
}
