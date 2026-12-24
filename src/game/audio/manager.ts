/**
 * 统一背景音乐管理器：全应用唯一的音频播放器（模块级单例），通过注入依赖适配测试与浏览器。
 *
 * 设计约束：
 * - 只用一首主题曲（BGM_SRC），通过音量倍率（BGM_MOOD_GAIN）与播放状态适配不同场景，不新建播放器。
 * - 使用 HTMLAudioElement，不引入 Web Audio 的 AudioContext。
 * - 用户首次手势后才创建并播放音频；play() 的拒绝全部被吞掉并写入 state.error，绝不影响游戏。
 * - 设置（enabled / volume）只读写 qf-bgm:settings，与游戏存档（qf-game:*）和站点数据（qf-rk:*）完全隔离。
 */
import { asset } from '../../lib/asset'

export type BgmMood = 'calm' | 'dialogue' | 'suspense' | 'climax' | 'ending'

export interface BgmState {
  enabled: boolean
  /** 0..1 用户主音量 */
  volume: number
  /** 当前是否真的在出声 */
  playing: boolean
  mood: BgmMood
  /** 音频元素已可用（canplay 或 play 成功） */
  ready: boolean
  /** 加载/播放失败信息（不影响游戏） */
  error: string | null
}

export const BGM_SRC = 'audio/zhaixing-theme.mp3'
export const BGM_STORAGE_KEY = 'qf-bgm:settings'

/** 默认用户音量（0..1） */
export const DEFAULT_BGM_VOLUME = 0.7

/**
 * 场景情绪 → 音量倍率（最终音量 = volume * 倍率 * fadeLevel，再钳制到 0..1）
 * calm 0.7：日常/平静叙事，主题曲退到背景
 * dialogue 0.85：对话推进，略高于 calm
 * suspense 1：悬疑紧张，完整音量
 * climax 1：高潮段落，保持存在感
 * ending 0.6：结局留白，回落
 */
export const BGM_MOOD_GAIN: Record<BgmMood, number> = {
  calm: 0.7,
  dialogue: 0.85,
  suspense: 1,
  climax: 1,
  ending: 0.6,
}

/** 启动淡入时长（ms） */
export const BGM_FADE_IN_MS = 700
/** 场景切换时先淡出的时长（ms） */
export const BGM_FADE_OUT_MS = 250
/** 淡入淡出定时器步长（ms） */
export const BGM_FADE_TICK_MS = 50

export interface BgmAudio {
  src: string
  loop: boolean
  preload: string
  volume: number
  paused: boolean
  play(): Promise<void> | void
  pause(): void
  load?(): void
  setAttribute?(name: string, value: string): void
  removeAttribute?(name: string): void
  addEventListener?(type: string, listener: () => void): void
  removeEventListener?(type: string, listener: () => void): void
}

export interface BgmStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): boolean | void
  removeItem(key: string): void
}

export interface BgmEventSource {
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

export interface BgmVisibilitySource {
  readonly hidden: boolean
  addEventListener(type: string, listener: () => void): void
  removeEventListener(type: string, listener: () => void): void
}

export interface BgmDeps {
  createAudio: () => BgmAudio | null
  resolveSrc: (path: string) => string
  storage: BgmStorage | null
  events: BgmEventSource | null
  visibility: BgmVisibilitySource | null
  now: () => number
  setInterval: (handler: () => void, ms: number) => unknown
  clearInterval: (handle: unknown) => void
}

export type BgmDepsInput = Partial<BgmDeps>

export interface BgmManager {
  getState(): BgmState
  subscribe(listener: (s: BgmState) => void): () => void
  /** 首次用户手势后调用；幂等；内部负责创建/恢复音频 */
  unlock(): void
  setEnabled(enabled: boolean): void
  setVolume(volume: number): void
  /** 切换场景情绪：只做淡出/淡入与音量适配，绝不新建播放器 */
  setMood(mood: BgmMood): void
  play(): Promise<void>
  pause(): void
  dispose(): void
  /** 重新绑定全局手势/可见性监听（React effect 挂载时调用；dispose 后可恢复使用） */
  attach(): void
}

const ERROR_LOAD = '背景音乐加载失败'
const ERROR_BLOCKED = '等待用户交互后继续播放'
const ERROR_UNSUPPORTED = '当前环境不支持背景音乐'

const GESTURE_EVENTS = ['pointerdown', 'keydown', 'touchend'] as const

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v)
const isMood = (v: unknown): v is BgmMood => typeof v === 'string' && v in BGM_MOOD_GAIN

const defaultResolveSrc = (path: string) => asset(path)

const defaultCreateAudio = (): BgmAudio | null => {
  if (typeof Audio === 'undefined') return null
  try {
    const el = new Audio()
    return el as unknown as BgmAudio
  } catch {
    return null
  }
}

const defaultStorage = (): BgmStorage | null => {
  if (typeof window === 'undefined') return null
  try {
    const ls = window.localStorage
    if (!ls) return null
    return {
      getItem: (key) => ls.getItem(key),
      setItem: (key, value) => {
        ls.setItem(key, value)
        return true
      },
      removeItem: (key) => ls.removeItem(key),
    }
  } catch {
    return null
  }
}

const defaultEvents = (): BgmEventSource | null => {
  if (typeof window === 'undefined') return null
  return {
    addEventListener: (type, listener) => window.addEventListener(type, listener as EventListener),
    removeEventListener: (type, listener) => window.removeEventListener(type, listener as EventListener),
  }
}

const defaultVisibility = (): BgmVisibilitySource | null => {
  if (typeof document === 'undefined') return null
  return {
    get hidden() {
      return document.hidden
    },
    addEventListener: (type, listener) => document.addEventListener(type, listener),
    removeEventListener: (type, listener) => document.removeEventListener(type, listener),
  }
}

const errorName = (e: unknown): string =>
  typeof e === 'object' && e !== null && 'name' in e ? String((e as { name?: unknown }).name) : ''

const describePlayError = (e: unknown): string => {
  if (errorName(e) === 'NotAllowedError') return ERROR_BLOCKED
  const msg = e instanceof Error ? e.message : typeof e === 'string' ? e : ''
  return msg ? `${ERROR_LOAD}：${msg}` : ERROR_LOAD
}

export function createBgmManager(input: BgmDepsInput = {}): BgmManager {
  const createAudio = input.createAudio ?? defaultCreateAudio
  const resolveSrc = input.resolveSrc ?? defaultResolveSrc
  const storage = input.storage !== undefined ? input.storage : defaultStorage()
  const events = input.events !== undefined ? input.events : defaultEvents()
  const visibility = input.visibility !== undefined ? input.visibility : defaultVisibility()
  const now = input.now ?? (() => Date.now())
  const setIntervalFn: BgmDeps['setInterval'] =
    input.setInterval ?? ((handler, ms) => globalThis.setInterval(handler, ms) as unknown)
  const clearIntervalFn: BgmDeps['clearInterval'] =
    input.clearInterval ??
    ((handle) => globalThis.clearInterval(handle as Parameters<typeof globalThis.clearInterval>[0]))

  const readSettings = (): { enabled: boolean; volume: number } => {
    const fallback = { enabled: true, volume: DEFAULT_BGM_VOLUME }
    if (!storage) return fallback
    try {
      const raw = storage.getItem(BGM_STORAGE_KEY)
      if (!raw) return fallback
      const parsed: unknown = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object') return fallback
      const rec = parsed as { enabled?: unknown; volume?: unknown }
      return {
        enabled: typeof rec.enabled === 'boolean' ? rec.enabled : fallback.enabled,
        volume: typeof rec.volume === 'number' && Number.isFinite(rec.volume) ? clamp01(rec.volume) : fallback.volume,
      }
    } catch {
      return fallback
    }
  }

  const initial = readSettings()
  let snapshot: BgmState = {
    enabled: initial.enabled,
    volume: initial.volume,
    playing: false,
    mood: 'calm',
    ready: false,
    error: null,
  }
  const listeners = new Set<(s: BgmState) => void>()

  let audio: BgmAudio | null = null
  let unlocked = false
  let attached = false
  let disposed = false
  let resumeOnVisible = false
  let fadeLevel = 0
  let fadeTimer: unknown = null
  let fadeToken = 0
  let playInFlight: Promise<void> | null = null
  let gestureArmed = false
  let visibilityBound = false
  /** 生命周期代号：dispose 后递增，用于丢弃旧音频元素迟到的 play() 回调 */
  let generation = 0

  const emit = () => {
    for (const listener of [...listeners]) {
      try {
        listener(snapshot)
      } catch {
        /* 订阅者异常不影响音频与游戏 */
      }
    }
  }

  const update = (patch: Partial<BgmState>) => {
    const next: BgmState = { ...snapshot, ...patch }
    if (
      next.enabled === snapshot.enabled &&
      next.volume === snapshot.volume &&
      next.playing === snapshot.playing &&
      next.mood === snapshot.mood &&
      next.ready === snapshot.ready &&
      next.error === snapshot.error
    ) {
      return
    }
    snapshot = next
    emit()
  }

  const persistSettings = () => {
    if (!storage) return
    try {
      storage.setItem(BGM_STORAGE_KEY, JSON.stringify({ enabled: snapshot.enabled, volume: snapshot.volume }))
    } catch {
      /* 存储被禁用/配额满：静默降级，不影响播放 */
    }
  }

  const applyVolume = () => {
    if (!audio) return
    const v = clamp01(snapshot.volume * BGM_MOOD_GAIN[snapshot.mood] * fadeLevel)
    try {
      audio.volume = v
    } catch {
      /* 个别浏览器对越界音量会抛错，已钳制，这里再兜底 */
    }
  }

  const stopFade = () => {
    if (fadeTimer !== null) {
      clearIntervalFn(fadeTimer)
      fadeTimer = null
    }
    fadeToken += 1
  }

  const runFade = (to: number, ms: number, done?: () => void) => {
    stopFade()
    const token = fadeToken
    const from = fadeLevel
    if (ms <= 0) {
      fadeLevel = clamp01(to)
      applyVolume()
      done?.()
      return
    }
    const start = now()
    const tick = () => {
      if (token !== fadeToken || disposed) return
      const progress = Math.min(1, Math.max(0, (now() - start) / ms))
      fadeLevel = from + (to - from) * progress
      applyVolume()
      if (progress >= 1) {
        if (fadeTimer !== null) {
          clearIntervalFn(fadeTimer)
          fadeTimer = null
        }
        done?.()
      }
    }
    fadeTimer = setIntervalFn(tick, BGM_FADE_TICK_MS)
  }

  const pauseElement = () => {
    stopFade()
    update({ playing: false })
    if (audio) {
      try {
        audio.pause()
      } catch {
        /* 暂停失败忽略 */
      }
    }
  }

  const onAudioCanPlay = () => {
    if (disposed) return
    update({ ready: true, error: snapshot.error === ERROR_LOAD ? null : snapshot.error })
  }

  const onAudioError = () => {
    if (disposed) return
    pauseElement()
    update({ ready: false, error: ERROR_LOAD })
  }

  const onAudioPause = () => {
    if (disposed || !audio) return
    if (!snapshot.playing) return
    // 只有外部中断（系统来电、锁屏、拔耳机等）才会在 playing=true 时被 pause
    if (!audio.paused) return
    stopFade()
    update({ playing: false })
    armGestureListeners()
  }

  const bindAudioListeners = (el: BgmAudio) => {
    if (typeof el.addEventListener !== 'function') return
    el.addEventListener('canplay', onAudioCanPlay)
    el.addEventListener('error', onAudioError)
    el.addEventListener('pause', onAudioPause)
  }

  const unbindAudioListeners = (el: BgmAudio) => {
    if (typeof el.removeEventListener !== 'function') return
    el.removeEventListener('canplay', onAudioCanPlay)
    el.removeEventListener('error', onAudioError)
    el.removeEventListener('pause', onAudioPause)
  }

  const ensureAudio = (): BgmAudio | null => {
    if (audio) return audio
    if (disposed) return null
    let el: BgmAudio | null = null
    try {
      el = createAudio()
    } catch {
      el = null
    }
    if (!el) {
      update({ playing: false, ready: false, error: ERROR_UNSUPPORTED })
      return null
    }
    try {
      el.loop = true
      el.preload = 'auto'
      el.volume = 0
      el.src = resolveSrc(BGM_SRC)
      // iOS Safari：标记内联播放属性，配合用户手势后的 play() 解锁
      if (typeof el.setAttribute === 'function') {
        el.setAttribute('playsinline', 'true')
        el.setAttribute('webkit-playsinline', 'true')
      }
      bindAudioListeners(el)
    } catch {
      update({ playing: false, ready: false, error: ERROR_LOAD })
      return null
    }
    audio = el
    return audio
  }

  const onGesture = () => {
    detachGestureListeners()
    unlock()
  }

  function armGestureListeners() {
    if (!events || gestureArmed || disposed || !attached) return
    gestureArmed = true
    for (const type of GESTURE_EVENTS) events.addEventListener(type, onGesture)
  }

  function detachGestureListeners() {
    if (!events || !gestureArmed) return
    gestureArmed = false
    for (const type of GESTURE_EVENTS) events.removeEventListener(type, onGesture)
  }

  const bindVisibility = () => {
    if (!visibility || visibilityBound) return
    visibility.addEventListener('visibilitychange', onVisibilityChange)
    visibilityBound = true
  }

  const unbindVisibility = () => {
    if (!visibility || !visibilityBound) return
    visibility.removeEventListener('visibilitychange', onVisibilityChange)
    visibilityBound = false
  }

  function onVisibilityChange() {
    if (disposed || !attached || !visibility) return
    if (visibility.hidden) {
      if (!snapshot.playing) return
      // 标签页隐藏：记下恢复意图并暂停
      resumeOnVisible = true
      pauseElement()
      return
    }
    if (!resumeOnVisible) return
    resumeOnVisible = false
    if (snapshot.enabled && unlocked && !snapshot.playing) void play()
  }

  const unlock = () => {
    if (disposed || !attached) return
    unlocked = true
    detachGestureListeners()
    if (!snapshot.enabled) return
    if (visibility?.hidden) {
      resumeOnVisible = true
      return
    }
    if (snapshot.playing && audio && !audio.paused) return
    void play()
  }

  const play = (): Promise<void> => {
    if (disposed || !attached) return Promise.resolve()
    if (!snapshot.enabled) return Promise.resolve()
    if (visibility?.hidden) {
      resumeOnVisible = true
      return Promise.resolve()
    }
    if (playInFlight) return playInFlight
    if (audio && snapshot.playing && !audio.paused) return Promise.resolve()

    const el = ensureAudio()
    if (!el) return Promise.resolve()

    const wasResume = snapshot.playing
    const retrying = snapshot.error !== null
    const gen = generation
    let request: Promise<void>
    try {
      if (retrying && typeof el.load === 'function') el.load()
      if (!wasResume) {
        fadeLevel = 0
        applyVolume()
      }
      request = Promise.resolve(el.play())
    } catch (e) {
      request = Promise.reject(e)
    }
    const attempt = request.then(
      () => {
        playInFlight = null
        if (disposed || gen !== generation) return
        if (visibility?.hidden) {
          // 播放获准前标签页已隐藏：不强行出声，回到页面后再恢复
          resumeOnVisible = true
          update({ playing: false, ready: true, error: null })
          try {
            el.pause()
          } catch {
            /* 忽略 */
          }
          return
        }
        update({ playing: true, ready: true, error: null })
        if (!wasResume) runFade(1, BGM_FADE_IN_MS)
      },
      (e: unknown) => {
        playInFlight = null
        if (disposed || gen !== generation) return
        if (errorName(e) === 'AbortError') {
          // 被 pause()/load() 打断属于正常控制流，不记为加载失败
          update({ playing: false })
          return
        }
        // play() 被拒绝（自动播放策略、文件缺失等）：记录到 state.error，绝不向外抛
        update({ playing: false, ready: false, error: describePlayError(e) })
        // 失败后重新等待下一次手势，用户一交互就自动重试
        armGestureListeners()
      },
    )
    playInFlight = attempt
    return attempt
  }

  const pause = () => {
    if (disposed) return
    resumeOnVisible = false
    pauseElement()
  }

  const setEnabled = (enabled: boolean) => {
    if (disposed) return
    const next = Boolean(enabled)
    if (snapshot.enabled === next) return
    update({ enabled: next })
    persistSettings()
    if (!next) {
      resumeOnVisible = false
      pauseElement()
      return
    }
    if (unlocked && attached && !visibility?.hidden) void play()
  }

  const setVolume = (volume: number) => {
    if (disposed) return
    if (!Number.isFinite(volume)) return
    const next = clamp01(volume)
    if (next === snapshot.volume) return
    update({ volume: next })
    applyVolume()
    persistSettings()
  }

  const setMood = (mood: BgmMood) => {
    if (disposed) return
    if (!isMood(mood) || mood === snapshot.mood) return
    update({ mood })
    if (!audio || !snapshot.playing) return
    // 场景切换：先淡出到 0，再淡入到新情绪对应的音量；只调音量，不新建播放器
    runFade(0, BGM_FADE_OUT_MS, () => {
      if (disposed || !snapshot.playing) return
      runFade(1, BGM_FADE_IN_MS)
    })
  }

  const dispose = () => {
    if (disposed && !attached) return
    disposed = true
    attached = false
    detachGestureListeners()
    unbindVisibility()
    stopFade()
    fadeLevel = 0
    resumeOnVisible = false
    unlocked = false
    playInFlight = null
    generation += 1
    const el = audio
    audio = null
    update({ playing: false, ready: false, error: null })
    if (el) {
      try {
        el.pause()
      } catch {
        /* 忽略 */
      }
      unbindAudioListeners(el)
      try {
        el.removeAttribute?.('src')
      } catch {
        /* 忽略 */
      }
      try {
        el.load?.()
      } catch {
        /* 释放媒体资源失败不影响卸载 */
      }
    }
  }

  const attach = () => {
    if (attached && !disposed) return
    disposed = false
    attached = true
    bindVisibility()
    if (!unlocked) armGestureListeners()
    applyVolume()
  }

  const subscribe = (listener: (s: BgmState) => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  }

  attach()

  return {
    getState: () => snapshot,
    subscribe,
    unlock,
    setEnabled,
    setVolume,
    setMood,
    play,
    pause,
    dispose,
    attach,
  }
}

/** 全应用唯一实例：所有场景/页面共用同一个音频元素 */
export const bgm: BgmManager = createBgmManager()
