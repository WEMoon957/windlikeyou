/** 键值存储抽象：浏览器端用 localStorage，测试用内存实现 */
export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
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
      } catch {
        /* 隐私模式或配额已满时静默降级 */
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
    },
    removeItem: (key) => {
      map.delete(key)
    },
    keys: () => [...map.keys()],
  }
}
