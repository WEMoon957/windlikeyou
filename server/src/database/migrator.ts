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

/** 迁移目录：优先 MIGRATIONS_DIR，其次工作目录下的 server/migrations，最后相对本文件 */
export function resolveMigrationsDir(): string {
  const candidates = [
    process.env.MIGRATIONS_DIR,
    path.resolve(process.cwd(), 'server/migrations'),
    path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../migrations'),
  ].filter((p): p is string => !!p)
  const found = candidates.find((p) => existsSync(p))
  if (!found) throw new Error('找不到迁移目录 server/migrations')
  return found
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
