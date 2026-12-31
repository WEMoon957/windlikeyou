import { createApp, resolvePublicDir } from './app'
import { loadConfig } from './config'
import { createPgDatabase } from './database/client'
import { logger } from './logger'
import { createMailer } from './services/mailer'

/**
 * 生产入口：单个前台 Node 进程，监听 0.0.0.0:$PORT（平台 runtime.port）。
 * 不在启动时执行数据库迁移（平台禁止部署期迁移）。
 */
async function main() {
  const config = loadConfig()
  if (config.DATABASE_SSL === 'disable' && config.DATABASE_PRIVATE_NETWORK === '1') {
    logger.warn({ msg: '数据库连接未加密：已按私有网络模式放行（DATABASE_PRIVATE_NETWORK=1）' })
  }
  const db = createPgDatabase(config)
  const mailer = createMailer(config, logger)

  // 启动即验证数据库可达；短暂不可用时重试，仍失败则以非零退出
  let connected = false
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      await db.query('SELECT 1')
      connected = true
      break
    } catch (err) {
      logger.warn({
        msg: 'database not ready',
        attempt,
        err: err instanceof Error ? err.message : String(err),
      })
      await new Promise((resolve) => setTimeout(resolve, 2000))
    }
  }
  if (!connected) throw new Error('数据库连接失败，服务不启动')

  const app = createApp({ db, config, mailer, logger }, { publicDir: resolvePublicDir() })
  const server = app.listen(config.PORT, '0.0.0.0', () => {
    logger.info({ msg: 'server listening', port: config.PORT, env: config.NODE_ENV })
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
