import { Pool } from 'pg'
import type { Config } from '../config'

export interface QueryResult<T> {
  rows: T[]
}

export interface Queryable {
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>
}

export interface TxHandle extends Queryable {
  /** 多语句脚本（迁移用）；不要传参数 */
  exec(sql: string): Promise<void>
}

export interface Database extends Queryable {
  /** 多语句脚本（迁移用）；不要传参数 */
  exec(sql: string): Promise<void>
  /** 单事务：回调抛错则整体回滚 */
  withTransaction<T>(fn: (tx: TxHandle) => Promise<T>): Promise<T>
  close(): Promise<void>
}

/**
 * 托管 PostgreSQL 连接池。
 * - 池上限很小：函数可能多实例，托管数据库有连接数限制。
 * - 不依赖进程内状态：任何业务状态都在数据库里，进程重启不丢数据。
 */
export function createPgDatabase(config: Config): Database {
  if (!config.DATABASE_URL) throw new Error('缺少 DATABASE_URL')

  const ssl =
    config.DATABASE_SSL === 'disable'
      ? false
      : config.DATABASE_SSL === 'verify-full'
        ? true
        : { rejectUnauthorized: false }

  const pool = new Pool({
    connectionString: config.DATABASE_URL,
    max: config.DATABASE_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    ssl,
    application_name: 'qiufeng-ruokui-game',
  })

  // 空闲连接出错不能拖垮进程
  pool.on('error', (err) => {
    process.stderr.write(
      `${JSON.stringify({ ts: new Date().toISOString(), level: 'error', msg: 'pg pool error', err: err.message })}\n`,
    )
  })

  const wrap = (client: { query: (text: string, params?: unknown[]) => Promise<{ rows: unknown[] }> }): TxHandle => ({
    async query<T>(text: string, params: unknown[] = []) {
      const res = await client.query(text, params)
      return { rows: res.rows as T[] }
    },
    async exec(sql: string) {
      await client.query(sql)
    },
  })

  return {
    query: wrap(pool).query,
    async exec(sql: string) {
      await pool.query(sql)
    },
    async withTransaction<T>(fn: (tx: TxHandle) => Promise<T>): Promise<T> {
      const client = await pool.connect()
      try {
        await client.query('BEGIN')
        const result = await fn(wrap(client))
        await client.query('COMMIT')
        return result
      } catch (err) {
        try {
          await client.query('ROLLBACK')
        } catch {
          /* 连接已断开时回滚失败可忽略 */
        }
        throw err
      } finally {
        client.release()
      }
    },
    async close() {
      await pool.end()
    },
  }
}
