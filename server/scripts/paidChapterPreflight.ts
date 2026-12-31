/**
 * 付费章节上架预检 CLI：调用 evaluatePaidChapter 做只读校验，不执行迁移、不写库。
 * 用法：
 *   npm run server:preflight -- <chapterCode> [--pglite [数据目录]] [--expect-status published|draft] [--json]
 */
import path from 'node:path'
import { loadConfig } from '../src/config'
import { createPgDatabase } from '../src/database/client'
import { createPgliteDatabase } from '../src/database/pglite'
import type { Database, Queryable } from '../src/database/client'
import { evaluatePaidChapter } from '../src/modules/commerce/preflight'
import type { Check, PreflightReport } from '../src/modules/commerce/preflight'

interface CliOptions {
  chapterCode: string
  usePglite: boolean
  pgliteDir: string
  expectStatus: 'published' | 'draft'
  json: boolean
}

function parseArgs(argv: string[]): CliOptions {
  let chapterCode: string | null = null
  let usePglite = false
  let pgliteDir = ''
  let expectStatus: 'published' | 'draft' = 'published'
  let json = false

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--pglite') {
      usePglite = true
      const next = argv[i + 1]
      if (next && !next.startsWith('--')) {
        pgliteDir = path.resolve(next)
        i++
      } else {
        pgliteDir = path.resolve(process.env.TMPDIR ?? '/tmp', 'qf-game-pglite')
      }
    } else if (arg === '--expect-status') {
      const value = argv[i + 1]
      if (value !== 'published' && value !== 'draft') {
        throw new Error('--expect-status 只支持 published 或 draft')
      }
      expectStatus = value
      i++
    } else if (arg === '--json') {
      json = true
    } else if (arg.startsWith('--')) {
      throw new Error(`未知参数：${arg}`)
    } else if (!chapterCode) {
      chapterCode = arg
    } else {
      throw new Error(`多余的参数：${arg}`)
    }
  }

  if (!chapterCode) {
    throw new Error(
      '用法：npm run server:preflight -- <chapterCode> [--pglite [数据目录]] [--expect-status published|draft] [--json]',
    )
  }
  return { chapterCode, usePglite, pgliteDir, expectStatus, json }
}

/** PGlite 可能是空库：未迁移时直接给出可操作的提示，而不是抛出 relation does not exist */
async function assertPgliteInitialized(db: Queryable, dir: string): Promise<void> {
  const { rows } = await db.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name IN ('story_chapters', 'commerce_products')`,
  )
  const tables = new Set(rows.map((r) => r.table_name))
  if (!tables.has('story_chapters') || !tables.has('commerce_products')) {
    throw new Error(
      `PGlite 数据库为空或尚未迁移（${dir}）：请先执行迁移与内容种子（npm run server:migrate -- --pglite ${dir} 与 npm run server:seed -- --pglite ${dir}）`,
    )
  }
}

function printReport(report: PreflightReport): void {
  const blockerChecks = report.checks.filter((c) => c.level === 'blocker')
  const warningChecks = report.checks.filter((c) => c.level === 'warning')
  const line = (c: Check) => `  ${c.ok ? '✓' : '✗'} ${c.name}：${c.detail}`

  console.log(`章节付费上架预检：${report.chapterCode}`)
  console.log('')
  console.log(`阻断项（blocker）：${report.blockers.length} 项未通过 / 共 ${blockerChecks.length} 项`)
  for (const check of blockerChecks) console.log(line(check))
  console.log('')
  console.log(`提醒项（warning）：${report.warnings.length} 项需确认 / 共 ${warningChecks.length} 项`)
  for (const check of warningChecks) console.log(line(check))
  console.log('')
  if (report.ok) {
    console.log(
      report.warnings.length > 0
        ? `结论：通过，可以上架（仍有 ${report.warnings.length} 项提醒需人工确认）`
        : '结论：通过，可以上架',
    )
  } else {
    console.log(`结论：不通过（阻断 ${report.blockers.length} 项，提醒 ${report.warnings.length} 项）`)
  }
}

async function main() {
  const opts = parseArgs(process.argv.slice(2))
  let db: Database
  if (opts.usePglite) {
    console.log(`使用本地模拟数据库（PGlite）：${opts.pgliteDir}`)
    db = await createPgliteDatabase(opts.pgliteDir)
  } else {
    const config = loadConfig()
    if (!config.DATABASE_URL) throw new Error('缺少 DATABASE_URL（或使用 --pglite 做本地模拟）')
    db = createPgDatabase(config)
  }

  try {
    if (opts.usePglite) await assertPgliteInitialized(db, opts.pgliteDir)
    const report = await evaluatePaidChapter(db, opts.chapterCode, { expectStatus: opts.expectStatus })
    if (opts.json) {
      console.log(JSON.stringify(report, null, 2))
    } else {
      printReport(report)
    }
    process.exitCode = report.ok ? 0 : 1
  } finally {
    await db.close()
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  process.exit(1)
})
