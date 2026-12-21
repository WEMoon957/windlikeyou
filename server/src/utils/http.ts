import type { NextFunction, Request, RequestHandler, Response } from 'express'
import { sha256 } from './crypto'

/** 包装异步路由：Express 4 不会自动转发 Promise 拒绝 */
export const asyncRoute =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next)
  }

/** 玩家相关响应一律禁止缓存 */
export const noStore = (res: Response): void => {
  res.setHeader('Cache-Control', 'no-store')
}

/** 内容读取：短缓存 + ETag；命中 If-None-Match 时返回 304 */
export function sendCacheable(req: Request, res: Response, body: unknown, maxAgeSeconds = 60): void {
  const json = JSON.stringify(body)
  const etag = `W/"${sha256(json).slice(0, 32)}"`
  res.setHeader('Cache-Control', `public, max-age=${maxAgeSeconds}`)
  res.setHeader('ETag', etag)
  if (req.header('if-none-match') === etag) {
    res.status(304).end()
    return
  }
  res.type('application/json').send(json)
}
