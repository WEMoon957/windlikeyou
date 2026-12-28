import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { gameApi } from './api'
import type { GameApiMode, GuestSession, PlayerProfile } from './api/contract'
import { asyncErrorMessage } from './hooks/useAsyncResource'
import { gameModeCopy } from './modeCopy'

interface GameState {
  ready: boolean
  /** 实现模式：local（本地 Mock）/ http（真实后端） */
  mode: GameApiMode
  session: GuestSession | null
  profile: PlayerProfile | null
  error: string | null
  refresh: () => Promise<void>
}

const GameContext = createContext<GameState | null>(null)

export function GameProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<Omit<GameState, 'refresh'>>({
    ready: false,
    mode: gameApi.mode,
    session: null,
    profile: null,
    error: null,
  })

  const refresh = useCallback(async () => {
    try {
      // 先取会话再取档案：HTTP 模式下档案依赖会话 Cookie，并行请求会抢在会话建立前返回 401
      const session = await gameApi.getSession()
      const profile = await gameApi.getProfile()
      setState({ ready: true, mode: gameApi.mode, session, profile, error: null })
    } catch (e) {
      const fallback = gameModeCopy(gameApi.mode).loadErrorTitle
      // 保留上一次成功的会话与档案：网络抖动不应把已加载的大厅/进度信息清空成未登录状态
      setState((prev) => ({
        ...prev,
        ready: true,
        mode: gameApi.mode,
        error: asyncErrorMessage(e, fallback),
      }))
    }
  }, [])

  useEffect(() => {
    void refresh()
  }, [refresh])

  const value = useMemo(() => ({ ...state, refresh }), [state, refresh])

  return <GameContext.Provider value={value}>{children}</GameContext.Provider>
}

export function useGame() {
  const ctx = useContext(GameContext)
  if (!ctx) throw new Error('useGame 必须在游戏布局内使用')
  return ctx
}
