import type { Queryable, QueryResult } from '../client'

/**
 * 用户级数据访问的统一入口：所有玩家数据的 SQL 都必须经由 forUser(tx, userId)。
 *
 * 约定：会话里的 userId 永远占据第一个参数 $1，由本模块注入，调用方无法传入别人的 ID；
 * SQL 必须显式引用 $1 作为用户约束（例如 WHERE user_id = $1），否则直接抛错。
 * 这样业务代码即使写错，也不可能查询到其他用户的数据。
 */
export interface UserScope {
  readonly userId: string
  query<T = Record<string, unknown>>(text: string, params?: unknown[]): Promise<QueryResult<T>>
}

const USER_SCOPE_SQL = /\$1(?!\d)/

export function forUser(tx: Queryable, userId: string): UserScope {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(userId)) {
    throw new Error('forUser 需要服务端签发的用户 ID')
  }
  return {
    userId,
    query<T>(text: string, params: unknown[] = []) {
      if (!USER_SCOPE_SQL.test(text)) {
        throw new Error('违反用户隔离约定：玩家数据查询必须用 $1 约束当前会话用户')
      }
      return tx.query<T>(text, [userId, ...params])
    },
  }
}
