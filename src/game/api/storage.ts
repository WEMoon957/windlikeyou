/** 键值存储抽象：浏览器端用 localStorage，测试用内存实现 */
export interface KeyValueStore {
  getItem(key: string): string | null
  /** 写入成功返回 true；失败（配额满/被禁用）返回 false，调用方据此提示玩家 */
  setItem(key: string, value: string): boolean
  removeItem(key: string): void
  keys(): string[]
}

export function browserStore(): KeyValueStore {
  return {
    getItem(key) {
      try {
        return window.localStorage.getItem(key)
      } catch {
        return null
      }
    },
    setItem(key, value) {
      try {
        window.localStorage.setItem(key, value)
        return true
      } catch {
        /* 隐私模式或配额已满：调用方会提示玩家，避免出现"提示已保存但实际没存" */
        return false
      }
    },
    removeItem(key) {
      try {
        window.localStorage.removeItem(key)
      } catch {
        /* 同上 */
      }
    },
    keys() {
      try {
        const out: string[] = []
        for (let i = 0; i < window.localStorage.length; i++) {
          const k = window.localStorage.key(i)
          if (k) out.push(k)
        }
        return out
      } catch {
        return []
      }
    },
  }
}

export function memoryStore(seed?: Record<string, string>): KeyValueStore {
  const map = new Map<string, string>(Object.entries(seed ?? {}))
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value)
      return true
    },
    removeItem: (key) => {
      map.delete(key)
    },
    keys: () => [...map.keys()],
  }
}
