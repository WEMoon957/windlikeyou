import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp, resolvePublicDir } from './app'
import { loadPglitePreviewConfig } from './config'
import { createPgliteDatabase } from './database/pglite'
import { resolveMigrationsDir, runMigrations } from './database/migrator'
import { seedContent } from './database/seedContent'
import type { SeedContent } from './database/seedContent'
import { createMailer } from './services/mailer'
import type { Database } from './database/client'
import { logger } from './logger'
import { createHash } from 'node:crypto'

/**
 * postgres 数据目录依赖一批运行时空目录（pg_notify 等）；
 * 打包/解包会丢弃空目录，复制快照后必须补建，否则恢复时报
 * `could not open directory "pg_notify"`。与快照生成器（makePgliteSnapshot.ts）
 * 产出的目录结构保持同步。
 */
const PG_EMPTY_DIRS = [
  'pg_commit_ts',
  'pg_dynshmem',
  'pg_logical/mappings',
  'pg_logical/snapshots',
  'pg_notify',
  'pg_replslot',
  'pg_serial',
  'pg_snapshots',
  'pg_stat',
  'pg_stat_tmp',
  'pg_tblspc',
  'pg_twophase',
  'pg_wal/archive_status',
  'pg_wal/summaries',
]

/**
 * 无人值守单机入口：PGlite（进程内 PostgreSQL）+ 同源托管前端静态资源。
 * 与生产入口（index.ts）的差异：
 * - 数据库不经 DATABASE_URL，由调用方注入进程内 PGlite，数据目录在 DATA_DIR（实例回收即清空）；
 * - 优先使用构建期生成的预种子快照（PGLITE_SNAPSHOT，含迁移与内容）：
 *   首次启动复制到数据目录即完成初始化，避免启动期种子事务把 wasm 内存冲到 ~1GiB
 *   （1GB 实例上会被 OOM kill）。快照缺失时回退为启动即迁移 + 种子（幂等）；
 * - 单独解析预览配置，标准生产入口仍要求真实数据库与邮件网关，
 *   但随后把 isProduction 置真：关闭 dev 探口（/dev/outbox），会话 Cookie 恒 Secure。
 *   邮件与账号入口在预览模式关闭，绝不伪报发送成功；
 *   游客会话（无需邮箱）承载全部游戏功能。
 */
async function main() {
  const config = loadPglitePreviewConfig()

  const snapshotDir = process.env.PGLITE_SNAPSHOT ? path.resolve(process.env.PGLITE_SNAPSHOT) : undefined
  const debug = process.env.PGDEBUG === '1' ? 1 : undefined

  // 已有目录不能静默换成空库、也不能删除。只有本次新建失败才允许回退。
  const primary = path.resolve(process.env.DATA_DIR ?? 'data', 'pglite')
  const fallback = path.join(os.tmpdir(), 'qf-pglite-' + createHash('sha256').update(primary).digest('hex').slice(0, 16))
  const failures: string[] = []
  let db: Database | undefined
  let openedDir: string | undefined
  const migrationsDir = resolveMigrationsDir()
  // 回退库若已存在，应优先续接，不把已有存档默默切回新创建的主目录。
  const candidates = !existsSync(primary) && existsSync(fallback) ? [fallback, primary] : [primary, fallback]
  for (const dataDir of candidates) {
    const preExisting = existsSync(dataDir)
    let opened: Database | undefined
    let created = false
    try {
      mkdirSync(path.dirname(dataDir), { recursive: true })
      if (!preExisting) {
        // 独占创建，避免并发失败时删除另一个进程的数据。
        mkdirSync(dataDir)
        created = true
        if (snapshotDir) {
          if (!existsSync(snapshotDir)) throw new Error('配置的 PGlite 快照不存在')
          cpSync(snapshotDir, dataDir, { recursive: true })
          for (const dir of PG_EMPTY_DIRS) mkdirSync(path.join(dataDir, dir), { recursive: true })
          logger.info({ msg: 'pglite initialized from snapshot', from: snapshotDir, dataDir })
        }
      }
      opened = await createPgliteDatabase(dataDir, { debug })
      await opened.query('SELECT 1')
      // 验证所有迁移及校验和；已有库只补未应用迁移，不覆盖玩家数据。
      const migration = await runMigrations(opened, migrationsDir)
      if ((!snapshotDir && !preExisting) || migration.applied.length > 0) {
        const seedPath = path.resolve(process.env.SEED_JSON ?? 'seed-content.json')
        const content = JSON.parse(readFileSync(seedPath, 'utf8')) as SeedContent
        const counts = await opened.withTransaction((tx) => seedContent(tx, content))
        logger.info({ msg: 'content seeded', counts })
      }
      const { rows } = await opened.query<{ count: string }>(
        "SELECT count(*)::text AS count FROM story_chapters WHERE status = 'published'",
      )
      if (Number(rows[0]?.count) === 0) throw new Error('数据库未包含已发布剧情，请检查快照与种子')
      db = opened
      openedDir = dataDir
      logger.info({ msg: preExisting ? 'pglite resumed existing data dir' : 'pglite ready', dataDir, migrationsApplied: migration.applied.length })
      break
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      failures.push(`${dataDir}: ${message}`)
      logger.warn({ msg: 'pglite data dir failed', dataDir, err: message })
      if (opened) await opened.close().catch(() => undefined)
      if (created) rmSync(dataDir, { recursive: true, force: true })
      if (preExisting || (!created && existsSync(dataDir))) {
        throw new Error(`已有数据目录无法打开；已保留原目录，不会切换至空库：${dataDir}: ${message}`)
      }
    }
  }
  if (!db) throw new Error(`所有候选数据目录均无法打开 PGlite：${failures.join('；')}`)
  const mailer = createMailer(config, logger)

  const app = createApp({ db, config, mailer, logger }, { publicDir: resolvePublicDir() })
  const server = app.listen(config.PORT, '0.0.0.0', () => {
    logger.info({ msg: 'server listening', port: config.PORT, env: config.NODE_ENV, db: 'pglite', dataDir: openedDir })
  })

  const shutdown = (signal: string) => {
    logger.info({ msg: 'shutting down', signal })
    server.close(() => {
      void db.close().finally(() => process.exit(0))
    })
    setTimeout(() => process.exit(1), 10_000).unref()
  }
  process.on('SIGTERM', () => shutdown('SIGTERM'))
  process.on('SIGINT', () => shutdown('SIGINT'))
}

main().catch((err) => {
  logger.error({ msg: 'startup failed', err: err instanceof Error ? err.message : String(err) })
  process.exit(1)
})
