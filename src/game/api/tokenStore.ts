/**
 * Bearer 备用鉴权的令牌保管（独立 API 方案）。
 *
 * 只有在服务端显式开启 SESSION_TOKEN_IN_BODY 时才会有令牌；
 * 此时令牌可被脚本读取，因此：
 * - 只放 sessionStorage（关掉标签页即失效），不写 localStorage、不进 URL；
 * - 退出登录时立即清除。
 */

export interface TokenStore {
  get(): string | null
  set(token: string | null): void
}

export const TOKEN_STORAGE_KEY = 'qf-game:session-token'

export function createTokenStore(storage?: Storage): TokenStore {
  let memory: string | null = null
  let store: Storage | null = storage ?? null
  if (!store) {
    try {
      store = typeof window === 'undefined' ? null : window.sessionStorage
    } catch {
      store = null
    }
  }

  return {
    get() {
      if (memory) return memory
      try {
        memory = store?.getItem(TOKEN_STORAGE_KEY) ?? null
      } catch {
        memory = null
      }
      return memory
    },
    set(token) {
      memory = token
      try {
        if (token) store?.setItem(TOKEN_STORAGE_KEY, token)
        else store?.removeItem(TOKEN_STORAGE_KEY)
      } catch {
        /* 隐私模式或配额已满时退化为仅内存保存 */
      }
    },
  }
}
