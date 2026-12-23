/**
 * 历史事件数据层入口：
 * - 默认 local 模式（纯前端读取仓库内档案，不依赖后端）；
 * - 构建时设置 VITE_HISTORY_API_MODE=http 切换到真实后端；
 *   未设置时回退读取 VITE_GAME_API_MODE，保持与游戏数据层开关一致；
 * - VITE_HISTORY_API_BASE 仅跨源部署时填写，未设置时回退 VITE_GAME_API_BASE。
 */
import { createHttpHistoryApi } from './httpHistoryApi'
import { createLocalHistoryApi } from './localHistoryApi'
import type { HistoryApi } from './contract'

export type HistoryApiMode = 'local' | 'http'

export interface HistoryApiEnv {
  VITE_HISTORY_API_MODE?: string
  VITE_GAME_API_MODE?: string
}

/** 解析数据层模式：HISTORY 专属开关优先，为空/未设时回退 GAME 开关；去空格、忽略大小写，仅 http 为 http */
export function resolveHistoryApiMode(env: HistoryApiEnv): HistoryApiMode {
  const raw = env.VITE_HISTORY_API_MODE?.trim() || env.VITE_GAME_API_MODE?.trim() || ''
  return raw.toLowerCase() === 'http' ? 'http' : 'local'
}

export const historyApiMode: HistoryApiMode = resolveHistoryApiMode(import.meta.env as unknown as HistoryApiEnv)

export const historyApiBase: string = import.meta.env.VITE_HISTORY_API_BASE ?? import.meta.env.VITE_GAME_API_BASE ?? ''

export const historyApi: HistoryApi =
  historyApiMode === 'http' ? createHttpHistoryApi({ baseUrl: historyApiBase }) : createLocalHistoryApi()

export { HistoryApiError } from './contract'
export { createLocalHistoryApi } from './localHistoryApi'
export { createHttpHistoryApi } from './httpHistoryApi'
export type { HistoryApi } from './contract'
