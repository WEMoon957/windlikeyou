/**
 * 安全的 localStorage 封装。
 *
 * 隐私模式、配额超限或站点数据被禁用时，localStorage 会直接抛异常；
 * 这些异常一旦冒泡进 React 渲染树就会让整页白屏，所以读写都走这里兜底。
 */

export function safeGetItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

/** 写入成功返回 true；配额满或被禁用时返回 false（调用方据此提示玩家） */
export function safeSetItem(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

export function safeRemoveItem(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    /* 忽略：存储不可用时本来也没有可删的东西 */
  }
}
