import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { gameApi } from './api'
import type { GameApiMode, GuestSession, PlayerProfile } from './api/contract'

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
      setState({
        ready: true,
        mode: gameApi.mode,
        session: null,
        profile: null,
        error: e instanceof Error ? e.message : '读取本地数据失败',
      })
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
