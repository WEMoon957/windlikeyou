/**
 * 统一背景音乐系统测试（node 环境，无 DOM）：
 * 通过注入假的音频元素、存储、事件源、可见性源与时钟，验证单例、解锁、
 * 静音、音量持久化隔离、场景切换不重复播放、失败容错、移动端恢复与卸载释放。
 */
import { describe, expect, it } from 'vitest'
import {
  BGM_FADE_IN_MS,
  BGM_FADE_OUT_MS,
  BGM_MOOD_GAIN,
  BGM_SRC,
  BGM_STORAGE_KEY,
  DEFAULT_BGM_VOLUME,
  bgm,
  createBgmManager,
  useBgm,
} from '../audio'
import type {
  BgmAudio,
  BgmEventSource,
  BgmMood,
  BgmState,
  BgmStorage,
  BgmVisibilitySource,
} from '../audio'

/* ---------------- 测试用假对象 ---------------- */

interface FakeAudio extends BgmAudio {
  playCalls: number
  pauseCalls: number
  loadCalls: number
  removed: string[]
  attrs: Record<string, string>
  playImpl: (() => Promise<void> | void) | null
  emit(type: string): void
  listenerCount(type?: string): number
}

function createFakeAudio(): FakeAudio {
  const table = new Map<string, Set<() => void>>()
  const attrs: Record<string, string> = {}
  const removed: string[] = []
  const audio: FakeAudio = {
    src: '',
    loop: false,
    preload: '',
    volume: 1,
    paused: true,
    playCalls: 0,
    pauseCalls: 0,
    loadCalls: 0,
    removed,
    attrs,
    playImpl: null,
    play() {
      audio.playCalls += 1
      if (audio.playImpl) return audio.playImpl()
      audio.paused = false
      return Promise.resolve()
    },
    pause() {
      audio.pauseCalls += 1
      const wasPaused = audio.paused
      audio.paused = true
      if (!wasPaused) audio.emit('pause')
    },
    load() {
      audio.loadCalls += 1
    },
    setAttribute(name, value) {
      attrs[name] = value
    },
    removeAttribute(name) {
      removed.push(name)
      delete attrs[name]
      if (name === 'src') audio.src = ''
    },
    addEventListener(type, listener) {
      let set = table.get(type)
      if (!set) {
        set = new Set()
        table.set(type, set)
      }
      set.add(listener)
    },
    removeEventListener(type, listener) {
      table.get(type)?.delete(listener)
    },
    emit(type) {
      for (const fn of [...(table.get(type) ?? [])]) fn()
    },
    listenerCount(type) {
      if (type) return table.get(type)?.size ?? 0
      let n = 0
      for (const set of table.values()) n += set.size
      return n
    },
  }
  return audio
}

interface FakeEvents extends BgmEventSource {
  dispatch(type: string): void
  listenerCount(type?: string): number
}

function createFakeEvents(): FakeEvents {
  const table = new Map<string, Set<() => void>>()
  const source: FakeEvents = {
    addEventListener(type, listener) {
      let set = table.get(type)
      if (!set) {
        set = new Set()
        table.set(type, set)
      }
      set.add(listener)
    },
    removeEventListener(type, listener) {
      table.get(type)?.delete(listener)
    },
    dispatch(type) {
      for (const fn of [...(table.get(type) ?? [])]) fn()
    },
    listenerCount(type) {
      if (type) return table.get(type)?.size ?? 0
      let n = 0
      for (const set of table.values()) n += set.size
      return n
    },
  }
  return source
}

interface FakeVisibility extends BgmVisibilitySource {
  setHidden(hidden: boolean): void
  dispatch(type: string): void
  listenerCount(type?: string): number
}

function createFakeVisibility(): FakeVisibility {
  const table = new Map<string, Set<() => void>>()
  let hidden = false
  const dispatch = (type: string) => {
    for (const fn of [...(table.get(type) ?? [])]) fn()
  }
  return {
    get hidden() {
      return hidden
    },
    addEventListener(type, listener) {
      let set = table.get(type)
      if (!set) {
        set = new Set()
        table.set(type, set)
      }
      set.add(listener)
    },
    removeEventListener(type, listener) {
      table.get(type)?.delete(listener)
    },
    dispatch,
    setHidden(next) {
      hidden = next
      dispatch('visibilitychange')
    },
    listenerCount(type) {
      if (type) return table.get(type)?.size ?? 0
      let n = 0
      for (const set of table.values()) n += set.size
      return n
    },
  }
}

interface FakeStorage extends BgmStorage {
  map: Map<string, string>
  accessed: string[]
  failGet: boolean
  failSet: boolean
}

function createFakeStorage(seed: Record<string, string> = {}): FakeStorage {
  const map = new Map(Object.entries(seed))
  const storage: FakeStorage = {
    map,
    accessed: [],
    failGet: false,
    failSet: false,
    getItem(key) {
      storage.accessed.push(key)
      if (storage.failGet) throw new Error('storage blocked')
      return map.get(key) ?? null
    },
    setItem(key, value) {
      storage.accessed.push(key)
      if (storage.failSet) throw new Error('quota exceeded')
      map.set(key, value)
      return true
    },
    removeItem(key) {
      storage.accessed.push(key)
      map.delete(key)
    },
  }
  return storage
}

function createClock() {
  let current = 0
  let nextId = 1
  const timers = new Map<number, { fn: () => void; every: number; next: number }>()
  return {
    now: () => current,
    setInterval: (fn: () => void, ms: number) => {
      const id = nextId++
      const every = Math.max(1, ms)
      timers.set(id, { fn, every, next: current + every })
      return id
    },
    clearInterval: (handle: unknown) => {
      timers.delete(handle as number)
    },
    advance(ms: number) {
      const target = current + ms
      for (let guard = 0; guard < 10_000; guard++) {
        let picked: number | null = null
        let pickedTime = Infinity
        for (const [id, timer] of timers) {
          if (timer.next <= target && timer.next < pickedTime) {
            pickedTime = timer.next
            picked = id
          }
        }
        if (picked === null) break
        const timer = timers.get(picked)
        if (!timer) break
        current = timer.next
        timer.next += timer.every
        timer.fn()
      }
      current = target
    },
    activeTimers: () => timers.size,
  }
}

interface SetupOptions {
  storage?: FakeStorage | null
  seedStorage?: Record<string, string>
  audioInit?: (audio: FakeAudio) => void
}

function setup(options: SetupOptions = {}) {
  const clock = createClock()
  const events = createFakeEvents()
  const visibility = createFakeVisibility()
  const storage = options.storage !== undefined ? options.storage : createFakeStorage(options.seedStorage)
  const created: FakeAudio[] = []
  const manager = createBgmManager({
    createAudio: () => {
      const audio = createFakeAudio()
      created.push(audio)
      options.audioInit?.(audio)
      return audio
    },
    resolveSrc: (p) => p,
    storage,
    events,
    visibility,
    now: clock.now,
    setInterval: clock.setInterval,
    clearInterval: clock.clearInterval,
  })
  return { manager, clock, events, visibility, storage, created }
}

const flush = async () => {
  for (let i = 0; i < 6; i++) await Promise.resolve()
}

/** 以一次 pointerdown 手势解锁并完成淡入 */
async function startBgm(options: SetupOptions = {}) {
  const t = setup(options)
  t.events.dispatch('pointerdown')
  await flush()
  const audio = t.created[0]
  t.clock.advance(BGM_FADE_IN_MS + 100)
  return { ...t, audio }
}

const storageOf = (value: unknown) => value as FakeStorage

/* ---------------- 测试 ---------------- */

describe('BGM 统一背景音乐系统', () => {
  describe('1. 初始化与单例', () => {
    it('状态初值正确，未解锁时不创建音频也不自动播放', async () => {
      const t = setup()
      expect(t.manager.getState()).toEqual({
        enabled: true,
        volume: DEFAULT_BGM_VOLUME,
        playing: false,
        mood: 'calm',
        ready: false,
        error: null,
      })
      expect(BGM_SRC).toBe('audio/zhaixing-theme.mp3')
      expect(BGM_STORAGE_KEY).toBe('qf-bgm:settings')
      await flush()
      expect(t.created).toHaveLength(0)
      expect(t.manager.getState().playing).toBe(false)
    })

    it('导出全应用单例与 Hook，常量与 mood 音量表齐全', () => {
      const state = bgm.getState()
      expect(state.mood).toBe('calm')
      expect(typeof state.enabled).toBe('boolean')
      expect(typeof state.volume).toBe('number')
      expect(typeof bgm.play).toBe('function')
      expect(typeof bgm.unlock).toBe('function')
      expect(typeof useBgm).toBe('function')
      expect(BGM_MOOD_GAIN).toEqual({
        calm: 0.7,
        dialogue: 0.85,
        suspense: 1,
        climax: 1,
        ending: 0.6,
      })
    })

    it('多次解锁/播放/切换情绪只创建一个音频实例，并配置 loop/preload/src 与 iOS 属性', async () => {
      const { manager, audio, created, clock, events } = await startBgm()
      expect(created).toHaveLength(1)
      expect(audio.loop).toBe(true)
      expect(audio.preload).toBe('auto')
      expect(audio.src).toBe(BGM_SRC)
      expect(audio.attrs.playsinline).toBeDefined()
      expect(audio.attrs['webkit-playsinline']).toBeDefined()
      expect(manager.getState()).toMatchObject({ playing: true, ready: true, error: null })
      manager.setMood('dialogue')
      await manager.play()
      manager.unlock()
      events.dispatch('keydown')
      clock.advance(BGM_FADE_OUT_MS + BGM_FADE_IN_MS + 100)
      expect(created).toHaveLength(1)
      expect(audio.playCalls).toBe(1)
    })

    it('从 qf-bgm:settings 恢复设置，损坏数据回退默认值并钳制音量', () => {
      const restored = setup({
        seedStorage: { [BGM_STORAGE_KEY]: JSON.stringify({ enabled: false, volume: 0.35 }) },
      })
      expect(restored.manager.getState()).toMatchObject({ enabled: false, volume: 0.35 })

      const broken = setup({ seedStorage: { [BGM_STORAGE_KEY]: '{oops' } })
      expect(broken.manager.getState()).toMatchObject({ enabled: true, volume: DEFAULT_BGM_VOLUME })

      const odd = setup({
        seedStorage: { [BGM_STORAGE_KEY]: JSON.stringify({ enabled: 'yes', volume: 9 }) },
      })
      expect(odd.manager.getState()).toMatchObject({ enabled: true, volume: 1 })

      const negative = setup({
        seedStorage: { [BGM_STORAGE_KEY]: JSON.stringify({ volume: -3 }) },
      })
      expect(negative.manager.getState()).toMatchObject({ enabled: true, volume: 0 })
    })
  })

  describe('2. 首次用户交互后解锁', () => {
    it('解锁前不调用 play；pointerdown 首次交互后创建音频并播放', async () => {
      const t = setup()
      expect(t.events.listenerCount('pointerdown')).toBeGreaterThan(0)
      expect(t.events.listenerCount('keydown')).toBeGreaterThan(0)
      expect(t.events.listenerCount('touchend')).toBeGreaterThan(0)
      expect(t.created).toHaveLength(0)

      t.events.dispatch('pointerdown')
      expect(t.created).toHaveLength(1)
      expect(t.created[0].playCalls).toBe(1)
      await flush()
      expect(t.manager.getState().playing).toBe(true)
      expect(t.manager.getState().ready).toBe(true)
      // 一次性监听：首次交互后全部解绑
      expect(t.events.listenerCount()).toBe(0)
      // 幂等：再次 unlock 不重复 play
      t.manager.unlock()
      await flush()
      expect(t.created[0].playCalls).toBe(1)
    })

    it('keydown 与 touchend 也能触发解锁', async () => {
      const keyboard = setup()
      keyboard.events.dispatch('keydown')
      await flush()
      expect(keyboard.created).toHaveLength(1)
      expect(keyboard.manager.getState().playing).toBe(true)

      const touch = setup()
      touch.events.dispatch('touchend')
      await flush()
      expect(touch.created).toHaveLength(1)
      expect(touch.manager.getState().playing).toBe(true)
    })

    it('静音状态下首次交互只解锁，不创建也不播放音频', async () => {
      const t = setup({
        seedStorage: { [BGM_STORAGE_KEY]: JSON.stringify({ enabled: false, volume: 0.5 }) },
      })
      t.events.dispatch('pointerdown')
      await flush()
      expect(t.created).toHaveLength(0)
      expect(t.manager.getState().playing).toBe(false)
    })
  })

  describe('3. 静音开关', () => {
    it('setEnabled(false) 暂停并同步状态，setEnabled(true) 恢复播放', async () => {
      const { manager, audio, created, clock, storage } = await startBgm()
      expect(manager.getState().playing).toBe(true)

      manager.setEnabled(false)
      expect(manager.getState()).toMatchObject({ enabled: false, playing: false })
      expect(audio.paused).toBe(true)
      expect(audio.pauseCalls).toBe(1)
      clock.advance(5000)
      expect(audio.playCalls).toBe(1)
      expect(JSON.parse(storageOf(storage).map.get(BGM_STORAGE_KEY) ?? '{}')).toMatchObject({ enabled: false })

      manager.setEnabled(false)
      expect(audio.pauseCalls).toBe(1)

      manager.setEnabled(true)
      await flush()
      expect(manager.getState()).toMatchObject({ enabled: true, playing: true })
      expect(audio.playCalls).toBe(2)
      expect(created).toHaveLength(1)
      clock.advance(BGM_FADE_IN_MS + 100)
      expect(audio.volume).toBeCloseTo(DEFAULT_BGM_VOLUME * BGM_MOOD_GAIN.calm, 5)
    })

    it('订阅者能收到开关状态变化，取消订阅后不再通知', async () => {
      const { manager } = await startBgm()
      const seen: BgmState[] = []
      const unsubscribe = manager.subscribe((s) => seen.push(s))
      manager.setEnabled(false)
      expect(seen.at(-1)).toMatchObject({ enabled: false, playing: false })
      unsubscribe()
      const count = seen.length
      manager.setEnabled(true)
      await flush()
      expect(seen).toHaveLength(count)
    })
  })

  describe('4. 音量设置与持久化隔离', () => {
    it('setVolume 生效并钳制到 0..1', async () => {
      const { manager, audio, clock } = await startBgm()
      manager.setVolume(0.5)
      expect(manager.getState().volume).toBe(0.5)
      expect(audio.volume).toBeCloseTo(0.5 * BGM_MOOD_GAIN.calm, 5)

      manager.setVolume(2)
      expect(manager.getState().volume).toBe(1)
      expect(audio.volume).toBeCloseTo(BGM_MOOD_GAIN.calm, 5)

      manager.setVolume(-3)
      expect(manager.getState().volume).toBe(0)
      expect(audio.volume).toBe(0)

      manager.setVolume(Number.NaN)
      expect(manager.getState().volume).toBe(0)

      manager.setVolume(0.8)
      clock.advance(50)
      expect(manager.getState().volume).toBe(0.8)
      expect(audio.volume).toBeCloseTo(0.8 * BGM_MOOD_GAIN.calm, 5)
    })

    it('设置只写入 qf-bgm:settings，不触碰 qf-game: / qf-rk:', async () => {
      const storage = createFakeStorage({
        'qf-game:guest-id': 'guest-1',
        'qf-game:guest-1:saves': '[]',
        'qf-rk:letters': '[]',
      })
      const t = setup({ storage })
      t.events.dispatch('pointerdown')
      await flush()
      t.manager.setVolume(0.42)
      t.manager.setEnabled(false)
      t.manager.setEnabled(true)

      expect(JSON.parse(storage.map.get(BGM_STORAGE_KEY) ?? '{}')).toEqual({ enabled: true, volume: 0.42 })
      expect(storage.map.get('qf-game:guest-id')).toBe('guest-1')
      expect(storage.map.get('qf-game:guest-1:saves')).toBe('[]')
      expect(storage.map.get('qf-rk:letters')).toBe('[]')
      expect(storage.accessed.length).toBeGreaterThan(0)
      for (const key of storage.accessed) {
        expect(key.startsWith('qf-bgm:')).toBe(true)
        expect(key.startsWith('qf-game:')).toBe(false)
        expect(key.startsWith('qf-rk:')).toBe(false)
      }
      expect([...storage.map.keys()].filter((k) => k.startsWith('qf-bgm:'))).toEqual([BGM_STORAGE_KEY])
    })

    it('存储不可用时静默降级', async () => {
      const storage = createFakeStorage()
      storage.failGet = true
      const t = setup({ storage })
      expect(t.manager.getState()).toMatchObject({ enabled: true, volume: DEFAULT_BGM_VOLUME })
      t.events.dispatch('pointerdown')
      await flush()
      storage.failSet = true
      expect(() => t.manager.setVolume(0.3)).not.toThrow()
      expect(t.manager.getState()).toMatchObject({ volume: 0.3, playing: true })

      const none = setup({ storage: null })
      expect(() => none.manager.setVolume(0.4)).not.toThrow()
      expect(none.manager.getState().volume).toBe(0.4)
    })
  })

  describe('5. 页面切换不重复播放与淡入淡出', () => {
    it('多次 setMood / play 不新建音频实例，也不重启播放', async () => {
      const { manager, audio, created, clock } = await startBgm()
      expect(created).toHaveLength(1)
      expect(audio.playCalls).toBe(1)

      manager.setMood('suspense')
      clock.advance(120)
      manager.setMood('climax')
      manager.setMood('dialogue')
      await manager.play()
      await manager.play()
      clock.advance(BGM_FADE_OUT_MS + BGM_FADE_IN_MS + 200)

      expect(created).toHaveLength(1)
      expect(audio.playCalls).toBe(1)
      expect(manager.getState()).toMatchObject({ mood: 'dialogue', playing: true })
      expect(audio.paused).toBe(false)
      expect(audio.volume).toBeCloseTo(DEFAULT_BGM_VOLUME * BGM_MOOD_GAIN.dialogue, 5)
    })

    it('setMood 先淡出再淡入，并按情绪倍率适配音量', async () => {
      const { manager, audio, clock } = await startBgm()
      manager.setVolume(1)
      clock.advance(100)
      expect(audio.volume).toBeCloseTo(BGM_MOOD_GAIN.calm, 5)

      // calm(0.7) → climax(1)：先验证淡出曲线
      manager.setMood('climax')
      clock.advance(50)
      expect(audio.volume).toBeCloseTo(0.8, 5)
      clock.advance(BGM_FADE_OUT_MS - 50)
      expect(audio.volume).toBe(0)
      // 再淡入
      clock.advance(50)
      expect(audio.volume).toBeGreaterThan(0)
      expect(audio.volume).toBeLessThan(0.2)
      clock.advance(BGM_FADE_IN_MS + 200)
      expect(audio.volume).toBeCloseTo(BGM_MOOD_GAIN.climax, 5)

      // mood 音量表逐一验证
      const expectations: Array<[BgmMood, number]> = [
        ['calm', 0.7],
        ['dialogue', 0.85],
        ['suspense', 1],
        ['ending', 0.6],
      ]
      for (const [mood, gain] of expectations) {
        manager.setMood(mood)
        clock.advance(BGM_FADE_OUT_MS + BGM_FADE_IN_MS + 200)
        expect(audio.volume).toBeCloseTo(gain, 5)
        expect(manager.getState().mood).toBe(mood)
      }
    })
  })

  describe('6. 播放失败不影响游戏', () => {
    it('play() 被拒绝时写入 state.error、不抛异常，修复后仍可恢复', async () => {
      const t = setup({
        audioInit: (audio) => {
          audio.playImpl = () => Promise.reject(new Error('audio missing'))
        },
      })
      t.events.dispatch('pointerdown')
      await flush()
      expect(t.manager.getState()).toMatchObject({ playing: false, ready: false })
      expect(t.manager.getState().error).toBeTruthy()

      // play() 始终 resolve，不向外抛未捕获异常
      await expect(t.manager.play()).resolves.toBeUndefined()
      expect(t.manager.getState().error).toBeTruthy()

      // 失败不影响游戏：切换情绪/调音量照常工作
      expect(() => {
        t.manager.setMood('suspense')
        t.manager.setVolume(0.5)
      }).not.toThrow()
      expect(t.manager.getState().mood).toBe('suspense')
      // 失败后已重新等待手势
      expect(t.events.listenerCount('pointerdown')).toBeGreaterThan(0)

      // 修复音频后恢复
      t.created[0].playImpl = null
      await t.manager.play()
      expect(t.manager.getState()).toMatchObject({ playing: true, ready: true, error: null })
      expect(t.created[0].loadCalls).toBeGreaterThan(0)
      t.clock.advance(BGM_FADE_IN_MS + 100)
      expect(t.created[0].volume).toBeCloseTo(0.5 * BGM_MOOD_GAIN.suspense, 5)
      expect(t.created).toHaveLength(1)
    })

    it('play() 同步抛错与音频 error 事件也不会崩溃', async () => {
      const t = setup({
        audioInit: (audio) => {
          audio.playImpl = () => {
            throw new Error('sync failure')
          }
        },
      })
      await expect(t.manager.play()).resolves.toBeUndefined()
      expect(t.manager.getState().error).toBeTruthy()
      expect(t.manager.getState().playing).toBe(false)

      const audio = t.created[0]
      audio.playImpl = null
      await t.manager.play()
      expect(t.manager.getState()).toMatchObject({ playing: true, error: null })

      // 音频元素加载失败事件
      audio.emit('error')
      expect(t.manager.getState()).toMatchObject({ playing: false, ready: false })
      expect(t.manager.getState().error).toBeTruthy()

      audio.playImpl = null
      await t.manager.play()
      expect(t.manager.getState()).toMatchObject({ playing: true, error: null })
    })
  })

  describe('7. 移动端音频恢复', () => {
    it('音频被外部暂停/中断后，再次 unlock 可恢复（iOS 场景）', async () => {
      const { manager, audio, events, created, clock } = await startBgm()
      expect(audio.paused).toBe(false)
      expect(audio.attrs.playsinline).toBeDefined()

      // 模拟系统中断：音频元素被外部 pause
      audio.pause()
      expect(manager.getState().playing).toBe(false)
      expect(events.listenerCount()).toBeGreaterThan(0)

      // 后续触摸手势解锁并恢复
      events.dispatch('touchend')
      await flush()
      expect(manager.getState().playing).toBe(true)
      expect(audio.paused).toBe(false)
      expect(audio.playCalls).toBe(2)
      expect(created).toHaveLength(1)
      clock.advance(BGM_FADE_IN_MS + 100)
      expect(audio.volume).toBeCloseTo(DEFAULT_BGM_VOLUME * BGM_MOOD_GAIN.calm, 5)
    })

    it('pause() 后可通过 play() 或 unlock() 恢复；标签页隐藏暂停、回到页面恢复', async () => {
      const { manager, audio, visibility, events } = await startBgm()

      manager.pause()
      expect(manager.getState().playing).toBe(false)
      expect(audio.paused).toBe(true)
      await manager.play()
      expect(manager.getState().playing).toBe(true)
      expect(audio.playCalls).toBe(2)

      // 标签页隐藏：暂停并记住恢复意图
      visibility.setHidden(true)
      expect(manager.getState().playing).toBe(false)
      expect(audio.paused).toBe(true)
      // 隐藏期间不自动播放
      await manager.play()
      expect(audio.playCalls).toBe(2)

      // 回到页面：合理恢复
      visibility.setHidden(false)
      await flush()
      expect(manager.getState().playing).toBe(true)
      expect(audio.playCalls).toBe(3)

      // 外部中断后 unlock 也能恢复
      audio.pause()
      expect(manager.getState().playing).toBe(false)
      manager.unlock()
      await flush()
      expect(manager.getState().playing).toBe(true)
      expect(audio.playCalls).toBe(4)
      expect(events.listenerCount()).toBe(0)
    })

    it('回到页面恢复被浏览器拒绝时，重新等待手势且不崩溃', async () => {
      const { manager, audio, visibility, events } = await startBgm()
      visibility.setHidden(true)
      audio.playImpl = () => Promise.reject(Object.assign(new Error('blocked'), { name: 'NotAllowedError' }))
      visibility.setHidden(false)
      await flush()
      expect(manager.getState().playing).toBe(false)
      expect(manager.getState().error).toBeTruthy()
      expect(events.listenerCount('pointerdown')).toBeGreaterThan(0)

      audio.playImpl = null
      events.dispatch('pointerdown')
      await flush()
      expect(manager.getState()).toMatchObject({ playing: true, error: null })
    })
  })

  describe('8. 页面卸载释放音频资源', () => {
    it('dispose 停止播放、解绑全部监听并释放音频资源，再次操作不报错', async () => {
      const { manager, audio, events, visibility, created, storage } = await startBgm()
      const seen: BgmState[] = []
      const unsubscribe = manager.subscribe((s) => seen.push(s))

      manager.dispose()
      expect(manager.getState()).toMatchObject({ playing: false, ready: false, error: null })
      expect(audio.paused).toBe(true)
      expect(audio.removed).toContain('src')
      expect(audio.src).toBe('')
      expect(audio.loadCalls).toBeGreaterThanOrEqual(1)
      expect(audio.listenerCount()).toBe(0)
      expect(events.listenerCount()).toBe(0)
      expect(visibility.listenerCount()).toBe(0)
      expect(seen.length).toBeGreaterThan(0)
      expect(storage).toBeTruthy()

      // dispose 幂等，且后续操作不报错、不再创建音频
      expect(() => {
        manager.dispose()
        manager.unlock()
        manager.pause()
        manager.setMood('climax')
        manager.setEnabled(false)
        manager.setVolume(0.1)
      }).not.toThrow()
      await expect(manager.play()).resolves.toBeUndefined()
      expect(created).toHaveLength(1)
      expect(audio.playCalls).toBe(1)
      expect(audio.pauseCalls).toBe(1)
      unsubscribe()
    })

    it('dispose 会解绑尚未触发的手势与可见性监听；attach 后可重新工作', async () => {
      const t = setup()
      expect(t.events.listenerCount()).toBeGreaterThan(0)
      expect(t.visibility.listenerCount('visibilitychange')).toBe(1)

      t.manager.dispose()
      expect(t.events.listenerCount()).toBe(0)
      expect(t.visibility.listenerCount()).toBe(0)

      // React 挂载/卸载生命周期：attach 重新绑定
      t.manager.attach()
      expect(t.events.listenerCount()).toBeGreaterThan(0)
      expect(t.visibility.listenerCount('visibilitychange')).toBe(1)
      t.events.dispatch('pointerdown')
      await flush()
      expect(t.created).toHaveLength(1)
      expect(t.manager.getState().playing).toBe(true)

      const audio = t.created[0]
      t.manager.dispose()
      expect(audio.paused).toBe(true)
      expect(t.manager.getState().playing).toBe(false)
    })

    it('dispose 后旧 play() Promise 迟到 resolve 不会让播放状态复活', async () => {
      let resolvePlay: () => void = () => undefined
      const t = setup({
        audioInit: (audio) => {
          audio.playImpl = () =>
            new Promise<void>((resolve) => {
              resolvePlay = () => {
                audio.paused = false
                resolve()
              }
            })
        },
      })
      const pending = t.manager.play()
      await flush()
      expect(t.created).toHaveLength(1)
      t.manager.dispose()
      resolvePlay()
      await pending
      await flush()
      expect(t.manager.getState()).toMatchObject({ playing: false, ready: false, error: null })
    })
  })
})
