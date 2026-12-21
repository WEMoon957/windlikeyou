import type { GameApi, GameApiMode } from './contract'
import { createHttpGameApi } from './httpGameApi'
import { createLocalGameApi } from './localGameApi'
import { browserStore } from './storage'

/**
 * 实现选择：默认 local（线上站点保持纯前端，不依赖后端，行为与 Phase 1 完全一致）。
 * 构建时设置 VITE_GAME_API_MODE=http 切换到真实后端；
 * VITE_GAME_API_BASE 仅在跨源部署（独立 API 方案）时填写，同源部署留空。
 */
export const gameApiMode: GameApiMode = import.meta.env.VITE_GAME_API_MODE === 'http' ? 'http' : 'local'

export const gameApi: GameApi =
  gameApiMode === 'http'
    ? createHttpGameApi({ baseUrl: import.meta.env.VITE_GAME_API_BASE })
    : createLocalGameApi(browserStore())
