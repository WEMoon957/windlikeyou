import type { NextFunction, Request, Response } from 'express'
import type { Config } from '../config'

const ALLOW_METHODS = 'GET, HEAD, POST, PUT, DELETE, OPTIONS'
const ALLOW_HEADERS = 'Content-Type, Idempotency-Key, Authorization'

/**
 * 跨源访问（独立 API 备用方案）：
 * - 只对 ALLOWED_ORIGINS 白名单中的来源下发 CORS 响应头，并允许携带会话 Cookie；
 * - 白名单为空（同源部署）时不做任何跨源放行；
 * - 预检请求直接应答，不进入会话解析与业务路由。
 * 写请求的来源校验仍由 originGuard 负责，这里只负责让浏览器能读到响应。
 */
export function cors(config: Config) {
  return (req: Request, res: Response, next: NextFunction) => {
    const origin = req.header('origin')
    if (!origin || !config.allowedOrigins.includes(origin)) return next()

    res.setHeader('Access-Control-Allow-Origin', origin)
    res.setHeader('Access-Control-Allow-Credentials', 'true')
    res.setHeader('Vary', 'Origin')

    if (req.method === 'OPTIONS') {
      res.setHeader('Access-Control-Allow-Methods', ALLOW_METHODS)
      res.setHeader('Access-Control-Allow-Headers', ALLOW_HEADERS)
      res.setHeader('Access-Control-Max-Age', '600')
      res.status(204).end()
      return
    }

    next()
  }
}
