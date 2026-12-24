export {
  BGM_SRC,
  BGM_STORAGE_KEY,
  BGM_MOOD_GAIN,
  DEFAULT_BGM_VOLUME,
  BGM_FADE_IN_MS,
  BGM_FADE_OUT_MS,
  BGM_FADE_TICK_MS,
  bgm,
  createBgmManager,
} from './manager'
export type {
  BgmMood,
  BgmState,
  BgmManager,
  BgmAudio,
  BgmDeps,
  BgmDepsInput,
  BgmStorage,
  BgmEventSource,
  BgmVisibilitySource,
} from './manager'
export { useBgm } from './useBgm'
