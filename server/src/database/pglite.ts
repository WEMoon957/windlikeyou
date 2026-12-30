import type { Database, TxHandle } from './client'

interface RawExecutor {
  query(sql: string, params?: unknown[]): Promise<{ rows: unknown[] }>
  exec(sql: string): Promise<unknown>
}

/**
 * 本地模拟数据库：PGlite（进程内真实 PostgreSQL）。
 * 只用于测试与本地验证；生产代码不引用本模块，因此不会把 PGlite 打进运行时产物。
 */
export async function createPgliteDatabase(
  dataDir?: string,
  opts?: { debug?: number },
): Promise<Database> {
  const { PGlite } = await import('@electric-sql/pglite')
  // debug 透传给 PGlite（DebugLevel 0-5）；用宽化断言避免在本模块引入 pglite 的类型依赖
  const pg = new PGlite(dataDir, opts as never) as unknown as RawExecutor & {
    transaction<T>(fn: (tx: RawExecutor) => Promise<T>): Promise<T>
    close(): Promise<void>
  }

  const wrap = (target: RawExecutor): TxHandle => ({
    async query<T>(text: string, params: unknown[] = []) {
      const res = await target.query(text, params)
      return { rows: res.rows as T[] }
    },
    async exec(sql: string) {
      await target.exec(sql)
    },
  })

  return {
    query: wrap(pg).query,
    exec: wrap(pg).exec,
    async withTransaction<T>(fn: (tx: TxHandle) => Promise<T>): Promise<T> {
      return pg.transaction(async (tx) => fn(wrap(tx)))
    },
    async close() {
      await pg.close()
    },
  }
}
