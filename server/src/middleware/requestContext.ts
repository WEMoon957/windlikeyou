import { randomUUID } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import type { Logger } from '../logger'
import { sha256 } from '../utils/crypto'

/** 请求 ID + 结构化访问日志。日志只含路径，不含查询串、请求体、令牌与邮箱 */
export function requestContext(logger: Logger) {
  return (req: Request, res: Response, next: NextFunction) => {
    const requestId = (req.header('x-request-id') ?? '').slice(0, 64) || randomUUID()
    req.requestId = requestId
    res.setHeader('X-Request-Id', requestId)

    const start = process.hrtime.bigint()
    res.on('finish', () => {
      const durationMs = Number(process.hrtime.bigint() - start) / 1e6
      logger.info({
        msg: 'request',
        requestId,
        method: req.method,
        path: req.path,
        status: res.statusCode,
        durationMs: Math.round(durationMs * 10) / 10,
        user: req.auth ? sha256(req.auth.userId).slice(0, 12) : null,
      })
    })
    next()
  }
}
