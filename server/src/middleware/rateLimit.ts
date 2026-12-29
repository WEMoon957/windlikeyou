import { randomBytes } from 'node:crypto'
import type { NextFunction, Request, Response } from 'express'
import type { Config } from '../config'
import { AppError } from '../errors'
import { sha256 } from '../utils/crypto'

interface Bucket {
  count: number
  resetAt: number
}

export interface RateLimitOptions {
  windowMs: number
  max: number
  key: (req: Request) => string
}

/**
 * 进程内固定窗口限流。超限返回 429 + Retry-After。
 * 局限：计数不跨实例共享，多实例下是近似限流（见《API 接口设计》§7）。
 */
export function createRateLimiter(config: Config, options: RateLimitOptions) {
  const buckets = new Map<string, Bucket>()

  return (req: Request, res: Response, next: NextFunction) => {
    if (config.RATE_LIMIT_ENABLED === '0') return next()

    const now = Date.now()
    if (buckets.size > 5000) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k)
    }

    const key = options.key(req)
    const bucket = buckets.get(key)
    if (!bucket || bucket.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs })
      return next()
    }

    bucket.count += 1
    if (bucket.count > options.max) {
      const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000))
      res.setHeader('Retry-After', String(retryAfter))
      return next(new AppError('RATE_LIMITED', '请求过于频繁，请稍后再试', { retryAfter }))
    }
    next()
  }
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
const IPV6 = /^[0-9a-f:.]+$/i

/** 只接受形如 IPv4 / IPv6 的取值，避免把任意字符串当成 IP 参与限流键 */
export function isIpLiteral(value: string): boolean {
  if (!value || value.length > 45) return false
  return IPV4.test(value) || (value.includes(':') && IPV6.test(value))
}

/** 客户端 IP：优先平台注入的 x-request-ip（需可信且形似 IP），其次 Express 解析结果；只使用其哈希 */
export function clientIp(req: Request, trustRequestIpHeader = true): string {
  if (trustRequestIpHeader) {
    const header = req.header('x-request-ip')
    if (header) {
      const first = header.split(',')[0].trim()
      if (isIpLiteral(first)) return first
    }
  }
  return req.ip || req.socket.remoteAddress || 'unknown'
}

/** 未配置 IP_HASH_SALT 时使用每次启动随机生成的盐：IP 哈希只在本次运行内稳定，足够限流与审计 */
const EPHEMERAL_SALT = randomBytes(16).toString('hex')

/** 客户端 IP 的加盐哈希（审计与限流共用；不保存原始 IP） */
export function hashClientIp(config: Config, req: Request): string {
  const salt = config.IP_HASH_SALT ?? EPHEMERAL_SALT
  return sha256(`${salt}|${clientIp(req, config.TRUST_REQUEST_IP_HEADER !== '0')}`).slice(0, 32)
}

export function ipKeyFactory(config: Config): (req: Request) => string {
  return (req) => `ip:${hashClientIp(config, req).slice(0, 24)}`
}

export function userKeyFactory(config: Config): (req: Request) => string {
  const byIp = ipKeyFactory(config)
  return (req) => (req.auth ? `user:${req.auth.userId}` : byIp(req))
}

export const MINUTE = 60_000
