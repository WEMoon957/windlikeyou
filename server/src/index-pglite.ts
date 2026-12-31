import { cpSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createApp, resolvePublicDir } from './app'
import { loadConfig } from './config'
import { createPgliteDatabase } from './database/pglite'
import { runMigrations } from './database/migrator'
import { seedContent } from './database/seedContent'
import type { SeedContent } from './database/seedContent'
import { createMailer } from './services/mailer'
import type { Database } from './database/client'
import { logger } from './logger'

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
 * - 配置按 development 解析（生产守卫要求外部数据库与真实邮件网关，本模式不具备），
 *   但随后把 isProduction 置真：关闭 dev 探口（/dev/outbox），会话 Cookie 恒 Secure。
 *   代价是邮箱验证码只进内存发件箱、无法送达，账号注册/绑定在无人值守环境不可用；
 *   游客会话（无需邮箱）承载全部游戏功能。
 */
async function main() {
  const config = loadConfig({ ...process.env, NODE_ENV: process.env.NODE_ENV ?? 'development' })
  config.isProduction = true

  // 本入口随后按生产对待（关闭 dev 探口、Cookie 恒 Secure），沙盒也必须同样拒绝：
  // 沙盒会开放模拟支付，任何人都能免费拿到付费权益。沙盒联调请走标准入口或测试用例。
  if (config.COMMERCE_SANDBOX === '1') {
    throw new Error('单进程（PGlite）入口禁止 COMMERCE_SANDBOX=1：沙盒会开放模拟支付')
  }

  const snapshotDir = process.env.PGLITE_SNAPSHOT ? path.resolve(process.env.PGLITE_SNAPSHOT) : undefined
  const debug = process.env.PGDEBUG === '1' ? 1 : undefined

  // 数据目录逐级降级：优先 DATA_DIR（实例回收即清空，存档留存期最长），
  // 某些平台的 /data 挂载可能不兼容 wasm postgres，再退到系统临时目录。
  // 只删除「本次启动自己复制出来的」目录；已存在的数据目录绝不清除（可能是玩家存档）。
  const candidates = [
    path.resolve(process.env.DATA_DIR ?? 'data', 'pglite'),
    path.join(os.tmpdir(), 'qf-pglite'),
  ]
  const failures: string[] = []
  let db: Database | undefined
  let openedDir: string | undefined
  for (const dataDir of candidates) {
    try {
      mkdirSync(path.dirname(dataDir), { recursive: true })
      const preExisting = existsSync(dataDir)
      if (!preExisting && snapshotDir && existsSync(snapshotDir)) {
        cpSync(snapshotDir, dataDir, { recursive: true })
        for (const dir of PG_EMPTY_DIRS) mkdirSync(path.join(dataDir, dir), { recursive: true })
        logger.info({ msg: 'pglite initialized from snapshot', from: snapshotDir, dataDir })
      } else if (!preExisting) {
        mkdirSync(dataDir, { recursive: true })
      }
      const opened = await createPgliteDatabase(dataDir, { debug })
      await opened.query('SELECT 1')
      db = opened
      openedDir = dataDir
      if (preExisting) logger.info({ msg: 'pglite resumed existing data dir', dataDir })
      break
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      failures.push(`${dataDir}: ${message}`)
      logger.warn({ msg: 'pglite data dir failed', dataDir, err: message })
      // 打不开且连 PG_VERSION 都没有 → 半成品，删掉让下次启动重新复制；
      // 有 PG_VERSION 说明是一个真实集群（可能含玩家存档），保留不清。
      if (!existsSync(path.join(dataDir, 'PG_VERSION'))) {
        rmSync(dataDir, { recursive: true, force: true })
      }
    }
  }
  if (!db) throw new Error(`所有候选数据目录均无法打开 PGlite：${failures.join('；')}`)
  const mailer = createMailer(config, logger)

  if (snapshotDir && existsSync(snapshotDir)) {
    // 快照已含迁移与种子；这里只做存在性校验级别的确认
    const { rows } = await db.query<{ present: string | null }>(
      `SELECT to_regclass('schema_migrations') AS present`,
    )
    if (!rows[0]?.present) throw new Error('快照缺少迁移记录，请重新构建快照')
    logger.info({ msg: 'snapshot verified (migrations present)' })
  } else {
    const migrations = await runMigrations(db, process.env.MIGRATIONS_DIR ?? path.resolve('migrations'))
    logger.info({
      msg: 'migrations applied',
      applied: migrations.applied.length,
      skipped: migrations.skipped.length,
    })

    const seedPath = path.resolve(process.env.SEED_JSON ?? 'seed-content.json')
    const content = JSON.parse(readFileSync(seedPath, 'utf8')) as SeedContent
    const counts = await db.withTransaction((tx) => seedContent(tx, content))
    logger.info({ msg: 'content seeded', counts })
  }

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
