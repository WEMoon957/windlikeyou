/**
 * 测试夹具：进程内 PostgreSQL（PGlite）+ 真实 Express 应用 + 内存发件箱。
 * 不使用 mock 数据库：约束、外键、唯一索引、事务回滚都按生产语义验证。
 */
import type { Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createApp } from '../src/app'
import { loadConfig } from '../src/config'
import type { Config } from '../src/config'
import type { Database } from '../src/database/client'
import { runMigrations } from '../src/database/migrator'
import { createPgliteDatabase } from '../src/database/pglite'
import { createMemoryLogger } from '../src/logger'
import type { Logger } from '../src/logger'
import { resetPruneThrottle } from '../src/middleware/session'
import { createOutboxMailer } from '../src/services/mailer'
import type { Mail } from '../src/services/mailer'
import { hashToken, newSessionToken } from '../src/utils/crypto'
import { seedTestContent } from './fixtures'

export interface TestContext {
  db: Database
  config: Config
  logger: Logger
  /** 全部日志行，用于断言「日志中不出现凭证」 */
  logs: Record<string, unknown>[]
  outbox: Mail[]
  baseUrl: string
  close(): Promise<void>
}

export interface TestResponse {
  status: number
  headers: Headers
  body: any
  text: string
}

export interface RequestInit {
  body?: unknown
  /** 直接发送的原始请求体（用于构造非法 JSON） */
  raw?: string
  headers?: Record<string, string>
  /** Idempotency-Key 请求头 */
  key?: string
  /** 不带会话（模拟未登录） */
  anonymous?: boolean
}

export interface TestClient {
  request(method: string, path: string, init?: RequestInit): Promise<TestResponse>
  /** 当前会话令牌（来自 Set-Cookie），用于 Authorization 备用方案验证 */
  readonly token: string | null
}

export async function createTestContext(
  env: Record<string, string> = {},
  options: { publicDir?: string } = {},
): Promise<TestContext> {
  resetPruneThrottle()
  const config = loadConfig({
    NODE_ENV: 'test',
    RATE_LIMIT_ENABLED: '0',
    MAIL_PROVIDER: 'log',
    IP_HASH_SALT: 'test-salt-000000',
    TRUST_PROXY: '0',
    ...env,
  })
  const db = await createPgliteDatabase()
  await runMigrations(db)
  await db.withTransaction((tx) => seedTestContent(tx))

  const logs: Record<string, unknown>[] = []
  const logger = createMemoryLogger(logs)
  const mailer = createOutboxMailer(logger)
  const app = createApp({ db, config, mailer, logger }, { publicDir: options.publicDir })

  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s))
  })
  const { port } = server.address() as AddressInfo

  return {
    db,
    config,
    logger,
    logs,
    outbox: mailer.outbox,
    baseUrl: `http://127.0.0.1:${port}`,
    async close() {
      server.closeAllConnections?.()
      await new Promise<void>((resolve) => server.close(() => resolve()))
      await db.close()
    },
  }
}

export function createClient(ctx: TestContext): TestClient {
  let cookie = ''
  let token: string | null = null

  return {
    get token() {
      return token
    },
    async request(method, path, init = {}) {
      const headers: Record<string, string> = { ...(init.headers ?? {}) }
      if (!init.anonymous && cookie) headers.cookie = cookie
      if (init.body !== undefined || init.raw !== undefined) headers['content-type'] = 'application/json'
      if (init.key) headers['idempotency-key'] = init.key

      const res = await fetch(`${ctx.baseUrl}${path}`, {
        method,
        headers,
        body: init.raw ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined),
      })

      const setCookie = res.headers.get('set-cookie')
      if (setCookie) {
        const pair = setCookie.split(';')[0]
        const value = pair.slice(pair.indexOf('=') + 1)
        token = value ? decodeURIComponent(value) : null
        cookie = value ? pair : ''
      }

      const text = await res.text()
      let body: unknown = null
      try {
        body = text ? JSON.parse(text) : null
      } catch {
        body = null
      }
      return { status: res.status, headers: res.headers, body, text }
    },
  }
}

/** 取出发件箱里最近一封邮件的 6 位验证码 */
export function lastCode(ctx: TestContext): string {
  const mail = ctx.outbox[ctx.outbox.length - 1]
  if (!mail) throw new Error('发件箱为空')
  const match = /\b(\d{6})\b/.exec(mail.text)
  if (!match) throw new Error(`邮件中没有验证码：${mail.text}`)
  return match[1]
}

/** 创建指定角色的用户并签发会话（作者后台测试用；令牌通过 Authorization 头携带） */
export async function createRoleClient(
  ctx: TestContext,
  role: 'player' | 'author' | 'admin',
): Promise<TestClient & { userId: string }> {
  const { rows } = await ctx.db.query<{ id: string }>(
    `INSERT INTO users (kind, role) VALUES ('guest', $1) RETURNING id`,
    [role],
  )
  const userId = rows[0].id
  const token = newSessionToken()
  await ctx.db.query(
    `INSERT INTO user_sessions (user_id, token_hash, kind, expires_at)
     VALUES ($1, $2, 'guest', now() + interval '1 day')`,
    [userId, hashToken(token)],
  )
  const base = createClient(ctx)
  return {
    userId,
    get token() {
      return base.token
    },
    request: (method, path, init = {}) =>
      base.request(method, path, {
        ...init,
        headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) },
      }),
  }
}

/** 生成符合格式要求的幂等键 */
let keySeq = 0
export const idemKey = (prefix = 'k'): string => `${prefix}-${Date.now().toString(36)}-${(keySeq++).toString(36)}`

export const errorCode = (res: TestResponse): string | undefined => res.body?.error?.code
