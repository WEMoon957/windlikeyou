import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Database } from './client'
import { sha256 } from '../utils/crypto'

export interface MigrationOutcome {
  applied: string[]
  skipped: string[]
}

export interface RollbackOutcome {
  rolledBack: string
  remaining: string[]
}

/** 迁移目录：优先 MIGRATIONS_DIR，其次工作目录下的 server/migrations，最后相对本文件 */
export function resolveMigrationsDir(): string {
  // CJS 单文件部署的 import.meta.url 不可用；只在前两个路径都不存在时才走源码兜底。
  for (const candidate of [process.env.MIGRATIONS_DIR, path.resolve(process.cwd(), 'server/migrations')]) {
    if (candidate && existsSync(candidate)) return candidate
  }
  if (import.meta.url) {
    const candidate = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migrations')
    if (existsSync(candidate)) return candidate
  }
  throw new Error('找不到迁移目录 server/migrations（部署时请设置 MIGRATIONS_DIR）')
}

const MIGRATION_LOCK_KEY = 728391001

/**
 * 正向迁移：每个文件在单事务内执行，并记录版本与校验和。
 * - 已记录且校验和一致 → 跳过；校验和不一致 → 报错（禁止悄悄改历史迁移）。
 * - 平台禁止部署期迁移，因此本函数只由独立脚本或测试调用，不在服务启动时执行。
 */
export async function runMigrations(db: Database, dir = resolveMigrationsDir()): Promise<MigrationOutcome> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
  const outcome: MigrationOutcome = { applied: [], skipped: [] }

  await db.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY])
  try {
    await db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version    text PRIMARY KEY,
        checksum   text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      );
    `)

    const { rows } = await db.query<{ version: string; checksum: string }>(
      'SELECT version, checksum FROM schema_migrations',
    )
    const recorded = new Map(rows.map((r) => [r.version, r.checksum]))

    for (const file of files) {
      const sql = await readFile(path.join(dir, file), 'utf8')
      const checksum = sha256(sql)
      const known = recorded.get(file)
      if (known) {
        if (known !== checksum) {
          throw new Error(`迁移 ${file} 的内容与已记录版本不一致（checksum 不匹配）`)
        }
        outcome.skipped.push(file)
        continue
      }
      await db.withTransaction(async (tx) => {
        await tx.exec(sql)
        await tx.query('INSERT INTO schema_migrations (version, checksum) VALUES ($1, $2)', [file, checksum])
      })
      outcome.applied.push(file)
    }
  } finally {
    await db.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY])
  }

  return outcome
}

/**
 * 回滚迁移：只允许回滚最新的一个已应用迁移，执行 down/<版本>.down.sql 并删除版本记录。
 * 与正向迁移共用同一把 advisory lock，避免并发迁移/回滚交错。
 */
export async function rollbackMigration(
  db: Database,
  version: string,
  dir = resolveMigrationsDir(),
): Promise<RollbackOutcome> {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.sql')).sort()
  if (!files.includes(version)) throw new Error(`未知的迁移版本：${version}`)

  const downName = `${version.replace(/\.sql$/, '')}.down.sql`
  const downPath = path.join(dir, 'down', downName)

  await db.query('SELECT pg_advisory_lock($1)', [MIGRATION_LOCK_KEY])
  try {
    const tableCheck = await db.query<{ present: string | null }>(
      `SELECT to_regclass('schema_migrations') AS present`,
    )
    const applied = tableCheck.rows[0]?.present
      ? (await db.query<{ version: string }>('SELECT version FROM schema_migrations ORDER BY version')).rows.map(
          (r) => r.version,
        )
      : []

    if (!applied.includes(version)) throw new Error(`迁移 ${version} 尚未应用，无法回滚`)
    const latest = applied[applied.length - 1]
    if (latest !== version) {
      throw new Error(`只能回滚最新的已应用迁移（当前最新：${latest}），无法回滚 ${version}`)
    }
    if (!existsSync(downPath)) throw new Error(`迁移 ${version} 缺少回滚脚本 down/${downName}`)
    const downSql = await readFile(downPath, 'utf8')

    await db.withTransaction(async (tx) => {
      await tx.exec(downSql)
      await tx.query('DELETE FROM schema_migrations WHERE version = $1', [version])
    })

    return { rolledBack: version, remaining: applied.filter((v) => v !== version) }
  } finally {
    await db.query('SELECT pg_advisory_unlock($1)', [MIGRATION_LOCK_KEY])
  }
}
