import { lazy } from 'react'
import type { ComponentType, LazyExoticComponent } from 'react'

const RELOAD_FLAG = 'qf-chunk-reload'

type Importer<T extends ComponentType<any>> = () => Promise<{ default: T }>

/**
 * 懒加载 + 失败自愈。
 * 发布新版本后，仍打开旧页面的用户会请求到已失效的 chunk（404 / 哈希不匹配），
 * 这里先重试一次，仍失败则整页刷新以取到最新资源；每个会话最多自动刷新一次，避免循环。
 */
export function lazyWithRetry<T extends ComponentType<any>>(
  factory: Importer<T>,
  retries = 1,
): LazyExoticComponent<T> {
  return lazy(async () => {
    let lastError: unknown
    for (let attempt = 0; attempt <= retries; attempt += 1) {
      try {
        const mod = await factory()
        try {
          sessionStorage.removeItem(RELOAD_FLAG)
        } catch {
          /* 隐私模式下不可写，忽略即可 */
        }
        return mod
      } catch (error) {
        lastError = error
        if (attempt < retries) {
          await new Promise((resolve) => setTimeout(resolve, 300 * (attempt + 1)))
        }
      }
    }
    if (typeof window !== 'undefined') {
      let alreadyReloaded = false
      try {
        alreadyReloaded = sessionStorage.getItem(RELOAD_FLAG) === '1'
        sessionStorage.setItem(RELOAD_FLAG, '1')
      } catch {
        /* 忽略 */
      }
      if (!alreadyReloaded) window.location.reload()
    }
    throw lastError
  })
}
