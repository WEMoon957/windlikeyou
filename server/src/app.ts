import { existsSync } from 'node:fs'
import path from 'node:path'
import express from 'express'
import type { Express, Request, Response } from 'express'
import type { AppDeps } from './types'
import { errorHandler, notFoundHandler } from './middleware/errorHandler'
import { cors } from './middleware/cors'
import { createRateLimiter, ipKeyFactory, MINUTE, userKeyFactory } from './middleware/rateLimit'
import { requestContext } from './middleware/requestContext'
import { originGuard, rejectIdentityFields } from './middleware/security'
import { createSessionResolver } from './middleware/session'
import { createAuthorAssetsRouter } from './modules/assets/routes'
import { createAuthRouter } from './modules/auth/routes'
import { createAuthorRouter } from './modules/author/routes'
import { createContentRouter } from './modules/content/routes'
import { createHistoryRouter } from './modules/history/routes'
import { createMigrationRouter } from './modules/migration/routes'
import { createPlayersRouter } from './modules/players/routes'
import { asyncRoute } from './utils/http'
import type { Mail } from './services/mailer'

export interface CreateAppOptions {
  /** 前端构建产物目录（FunctionWeb 下由网关直出静态目录；未映射的根文件由函数返回） */
  publicDir?: string
}

export function createApp(deps: AppDeps, options: CreateAppOptions = {}): Express {
  const { db, config, logger } = deps
  const app = express()

  app.disable('x-powered-by')
  if (config.TRUST_PROXY === '1') app.set('trust proxy', 1)

  app.use(requestContext(logger))
  app.use(cors(config))
  app.use(express.json({ limit: '512kb' }))
  app.use(originGuard(config))
  app.use(createSessionResolver(db, config))
  app.use(rejectIdentityFields)

  // 平台健康检查：只证明进程存活，不依赖数据库
  const liveness = (_req: Request, res: Response) => {
    res.json({ status: 'ok' })
  }
  app.get('/health', liveness)
  // 站点根路径：配置了前端产物时返回首页（HashRouter 站点入口），否则退化为存活探针
  const indexFile = options.publicDir ? path.join(options.publicDir, 'index.html') : undefined
  app.get('/', (req, res) => {
    if (indexFile && existsSync(indexFile)) {
      res.setHeader('Cache-Control', 'no-store')
      res.sendFile(indexFile)
      return
    }
    liveness(req, res)
  })
  app.get(
    '/api/health',
    asyncRoute(async (_req, res) => {
      try {
        await db.query('SELECT 1')
        res.json({ status: 'ok', db: 'ok' })
      } catch (err) {
        logger.error({ msg: 'health check failed', err: err instanceof Error ? err.message : String(err) })
        res.status(503).json({ status: 'degraded', db: 'fail' })
      }
    }),
  )

  // API v1（破坏性变更使用新前缀 /api/game/v2/*）
  const game = express.Router()
  const contentLimit = createRateLimiter(config, { windowMs: MINUTE, max: 600, key: ipKeyFactory(config) })
  const userReadLimit = createRateLimiter(config, { windowMs: MINUTE, max: 120, key: userKeyFactory(config) })

  game.use(createAuthRouter(deps))
  game.use(contentLimit, userReadLimit, createContentRouter(deps))
  game.use('/history', contentLimit, userReadLimit, createHistoryRouter(deps))
  // 作者后台：角色守卫在各自 router 内（未登录 401、角色不符 403）
  game.use('/author/assets', createAuthorAssetsRouter(deps))
  game.use('/author', createAuthorRouter(deps))
  game.use(createPlayersRouter(deps))
  game.use(createMigrationRouter(deps))
  // 未匹配的 /api/game/* 路径统一 404（不落到玩家路由的会话校验上）
  game.use(notFoundHandler)
  // 开发/测试辅助：读取内存发件箱（仅非生产且 MAIL_PROVIDER=log 时启用）
  // 必须注册在 /api/game 挂载之前：否则会被上面的 404 中间件先吃掉，永远拿不到
  const outbox = (deps.mailer as { outbox?: Mail[] }).outbox
  if (!config.isProduction && config.MAIL_PROVIDER === 'log' && outbox) {
    app.get('/api/game/dev/outbox', (_req, res) => {
      res.json({ mails: outbox.slice(-20) })
    })
  }
  app.use('/api/game', game)
  app.use('/api', notFoundHandler)

  // 前端静态资源：站点为 HashRouter，不需要 SPA 回退；未知路径保持 404
  if (options.publicDir && existsSync(options.publicDir)) {
    app.use(express.static(options.publicDir, { index: 'index.html', extensions: false }))
  }

  app.use(errorHandler(logger))
  return app
}

export const resolvePublicDir = (env: Record<string, string | undefined> = process.env): string | undefined => {
  const dir = env.PUBLIC_DIR
  return dir ? path.resolve(dir) : undefined
}
