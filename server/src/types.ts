import type { Request } from 'express'
import type { Config } from './config'
import type { Database } from './database/client'
import type { Logger } from './logger'
import type { Mailer } from './services/mailer'

/** 会话解析结果：user_id 只来自这里，任何请求参数都不能覆盖 */
export interface AuthContext {
  userId: string
  sessionId: string
  kind: 'guest' | 'account'
  role: 'player' | 'author' | 'admin'
  email: string | null
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthContext
      requestId?: string
    }
  }
}

export interface AppDeps {
  db: Database
  config: Config
  mailer: Mailer
  logger: Logger
}

export type AuthedRequest = Request & { auth: AuthContext }
