import { useCallback, useSyncExternalStore } from 'react'
import { bgm } from './manager'
import type { BgmState } from './manager'

const subscribe = (onChange: () => void) => bgm.subscribe(onChange)

/** 订阅全局 BGM 状态；getState() 返回稳定快照，满足 useSyncExternalStore 的要求 */
export function useBgm(): BgmState & { setEnabled: (v: boolean) => void; setVolume: (v: number) => void } {
  const state = useSyncExternalStore(subscribe, bgm.getState, bgm.getState)
  const setEnabled = useCallback((v: boolean) => bgm.setEnabled(v), [])
  const setVolume = useCallback((v: number) => bgm.setVolume(v), [])
  return { ...state, setEnabled, setVolume }
}
