/**
 * 活动玩法的纯逻辑：点灯、祝签、心愿的记录结构与读写。
 *
 * 存储约定：
 * - 每个活动、每种记录各占一个键：qf-rk:event:<活动 id>:<槽位>（沿用站点 qf-rk: 前缀，
 *   与游戏存档 qf-game: 完全隔离）；
 * - 冬至消寒签继续用旧键 qf-rk:event:dongzhi 与旧结构 { drawn, lastDate }，这里只读不迁；
 * - 节日的记录按槽位分开：:light（点灯）/ :fortune（祝签）/ :gift（礼物）/ :wish（心愿），
 *   互不覆盖，也不碰冬至的键。
 *
 * 全部函数都是纯函数或「存储适配器 + 纯逻辑」，方便单测注入内存存储。
 */
import { festivalStorageKey } from '../data/events'
import { pickBySeed } from './festival'
import { safeGetItem, safeSetItem } from './storage'

export type EventSlot = 'light' | 'fortune' | 'wish' | 'gift'

/** 活动记录键：qf-rk:event:<活动 id>:<槽位> */
export const eventSlotKey = (eventId: string, slot: EventSlot): string =>
  `${festivalStorageKey(eventId)}:${slot}`

export interface KeyValueStore {
  getItem(key: string): string | null
  setItem(key: string, value: string): boolean
}

/** 浏览器存储：走 safeGetItem / safeSetItem，隐私模式或配额满时静默降级 */
export const browserStore: KeyValueStore = {
  getItem: safeGetItem,
  setItem: safeSetItem,
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const isDateKey = (v: unknown): v is string =>
  typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)

const isIndex = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0

/** 旧抽签记录的下标校验：与旧版一致，只要求是整数（不额外收窄取值范围） */
const isLegacyIndex = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

/**
 * 由本地日期键推出确定性种子（FNV-1a）。
 * 同一天抽到同一支签、点亮同一句祝语：结果可复现，也便于「今天的结果」反复查看。
 */
export function seedForDate(dateKey: string): number {
  let h = 2166136261
  for (let i = 0; i < dateKey.length; i += 1) {
    h ^= dateKey.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return Math.abs(h)
}

const parseEntries = <T extends { date: string }>(
  raw: string | null,
  pick: (item: Record<string, unknown>) => T | null,
): T[] => {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    const list = isRecord(parsed) && Array.isArray(parsed.entries) ? parsed.entries : []
    const out: T[] = []
    const seen = new Set<string>()
    for (const item of list) {
      if (!isRecord(item)) continue
      const entry = pick(item)
      // 每天一条：脏数据里重复的日期只保留第一条
      if (!entry || seen.has(entry.date)) continue
      seen.add(entry.date)
      out.push(entry)
    }
    return out
  } catch {
    return []
  }
}

/* ---------- 点亮枫灯 ---------- */

export interface LightEntry {
  /** 本地自然日 YYYY-MM-DD */
  date: string
  /** 祝语池下标 */
  blessing: number
  /** 点亮时刻（ISO 字符串，仅作纪念） */
  at: string
}

export function parseLightEntries(raw: string | null): LightEntry[] {
  return parseEntries<LightEntry>(raw, (item) => {
    if (!isDateKey(item.date) || !isIndex(item.blessing)) return null
    return { date: item.date, blessing: item.blessing, at: typeof item.at === 'string' ? item.at : '' }
  })
}

export interface LightResult {
  entries: LightEntry[]
  entry: LightEntry | null
  /** 今天已经点亮过：这次点击不产生新记录 */
  alreadyLit: boolean
}

/** 点亮枫灯：每个本地自然日只生成一条正式记录，重复点击原样返回已有记录 */
export function lightLantern(
  entries: readonly LightEntry[],
  today: string,
  poolSize: number,
  now: Date,
): LightResult {
  const existing = entries.find((e) => e.date === today)
  if (existing) return { entries: [...entries], entry: existing, alreadyLit: true }
  if (poolSize <= 0) return { entries: [...entries], entry: null, alreadyLit: false }
  const pool = Array.from({ length: poolSize }, (_, i) => i)
  const blessing = pickBySeed(pool, seedForDate(today)) ?? 0
  const entry: LightEntry = { date: today, blessing, at: now.toISOString() }
  return { entries: [...entries, entry], entry, alreadyLit: false }
}

export const readLightEntries = (store: KeyValueStore, eventId: string): LightEntry[] =>
  parseLightEntries(store.getItem(eventSlotKey(eventId, 'light')))

export const writeLightEntries = (
  store: KeyValueStore,
  eventId: string,
  entries: readonly LightEntry[],
): boolean => store.setItem(eventSlotKey(eventId, 'light'), JSON.stringify({ entries }))

/* ---------- 每日一抽：祝签与礼物共用同一套结构 ---------- */

/** 每天一条、按日期确定性取下标的记录 */
export interface DailyDrawEntry {
  /** 本地自然日 YYYY-MM-DD */
  date: string
  /** 池内下标 */
  index: number
  /** 抽取时刻（ISO 字符串，仅作纪念） */
  at: string
}

export function parseDailyDrawEntries(raw: string | null): DailyDrawEntry[] {
  return parseEntries<DailyDrawEntry>(raw, (item) => {
    if (!isDateKey(item.date) || !isIndex(item.index)) return null
    return { date: item.date, index: item.index, at: typeof item.at === 'string' ? item.at : '' }
  })
}

export interface DailyDrawResult {
  entries: DailyDrawEntry[]
  entry: DailyDrawEntry | null
  /** 今天已经抽过 / 拆过：这次点击不产生新记录 */
  alreadyDrawn: boolean
}

/** 每个本地自然日最多一次：当天已有记录就原样返回，否则按日期种子取下标 */
export function drawDaily(
  entries: readonly DailyDrawEntry[],
  today: string,
  poolSize: number,
  now: Date,
): DailyDrawResult {
  const existing = entries.find((e) => e.date === today)
  if (existing) return { entries: [...entries], entry: existing, alreadyDrawn: true }
  if (poolSize <= 0) return { entries: [...entries], entry: null, alreadyDrawn: false }
  const pool = Array.from({ length: poolSize }, (_, i) => i)
  const index = pickBySeed(pool, seedForDate(today)) ?? 0
  const entry: DailyDrawEntry = { date: today, index, at: now.toISOString() }
  return { entries: [...entries, entry], entry, alreadyDrawn: false }
}

export type DailyViewState = 'sealed' | 'revealed'

export interface DailyView {
  state: DailyViewState
  entry: DailyDrawEntry | null
}

/**
 * 展示状态：今天没有记录就是 sealed。
 * sealed 时组件拿不到内容——签文与礼物只在 revealed 分支里按 entry.index 去池里取。
 */
export function dailyView(entries: readonly DailyDrawEntry[], today: string): DailyView {
  const entry = entries.find((e) => e.date === today) ?? null
  return entry ? { state: 'revealed', entry } : { state: 'sealed', entry: null }
}

const readDaily = (store: KeyValueStore, eventId: string, slot: EventSlot): DailyDrawEntry[] =>
  parseDailyDrawEntries(store.getItem(eventSlotKey(eventId, slot)))

const writeDaily = (
  store: KeyValueStore,
  eventId: string,
  slot: EventSlot,
  entries: readonly DailyDrawEntry[],
): boolean => store.setItem(eventSlotKey(eventId, slot), JSON.stringify({ entries }))

/* ---------- 节日祝签（:fortune） ---------- */

export type FortuneEntry = DailyDrawEntry
export type FortuneResult = DailyDrawResult
export type FortuneViewState = DailyViewState
export type FortuneView = DailyView

export const parseFortuneEntries = parseDailyDrawEntries
/** 抽签：每个本地自然日最多一次，重复点击原样返回已有结果 */
export const drawFortune = drawDaily
export const fortuneView = dailyView

export const readFortuneEntries = (store: KeyValueStore, eventId: string): FortuneEntry[] =>
  readDaily(store, eventId, 'fortune')

export const writeFortuneEntries = (
  store: KeyValueStore,
  eventId: string,
  entries: readonly FortuneEntry[],
): boolean => writeDaily(store, eventId, 'fortune', entries)

/* ---------- 圣诞礼物（:gift） ---------- */

export type GiftEntry = DailyDrawEntry
export type GiftResult = DailyDrawResult
export type GiftView = DailyView

export const parseGiftEntries = parseDailyDrawEntries
/** 拆礼物：每个本地自然日最多拆一份，重复点击原样返回已有结果 */
export const openGift = drawDaily
export const giftView = dailyView

export const readGiftEntries = (store: KeyValueStore, eventId: string): GiftEntry[] =>
  readDaily(store, eventId, 'gift')

export const writeGiftEntries = (
  store: KeyValueStore,
  eventId: string,
  entries: readonly GiftEntry[],
): boolean => writeDaily(store, eventId, 'gift', entries)

/* ---------- 今夜心愿 ---------- */

export interface WishItem {
  id: string
  text: string
  createdAt: string
  updatedAt: string
}

export function parseWishes(raw: string | null): WishItem[] {
  if (!raw) return []
  try {
    const parsed: unknown = JSON.parse(raw)
    const list = isRecord(parsed) && Array.isArray(parsed.items) ? parsed.items : []
    const out: WishItem[] = []
    const seen = new Set<string>()
    for (const item of list) {
      if (!isRecord(item)) continue
      const { id, text } = item
      if (typeof id !== 'string' || !id || typeof text !== 'string' || !text.trim()) continue
      if (seen.has(id)) continue
      seen.add(id)
      out.push({
        id,
        text,
        createdAt: typeof item.createdAt === 'string' ? item.createdAt : '',
        updatedAt: typeof item.updatedAt === 'string' ? item.updatedAt : '',
      })
    }
    return out
  } catch {
    return []
  }
}

/** 规整心愿文本：去首尾空白并截断到上限 */
export function normalizeWishText(text: string, maxLength: number): string {
  const trimmed = text.trim()
  return trimmed.length > maxLength ? trimmed.slice(0, maxLength) : trimmed
}

const newWishId = (): string => {
  const c = globalThis.crypto
  if (c && typeof c.randomUUID === 'function') return c.randomUUID()
  return `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** 新增心愿；空文本原样返回（调用方据此提示玩家） */
export function addWish(
  list: readonly WishItem[],
  text: string,
  now: Date,
  maxLength: number,
): WishItem[] {
  const value = normalizeWishText(text, maxLength)
  if (!value) return [...list]
  const at = now.toISOString()
  return [{ id: newWishId(), text: value, createdAt: at, updatedAt: at }, ...list]
}

/** 编辑心愿；找不到 id 或文本为空时原样返回 */
export function updateWish(
  list: readonly WishItem[],
  id: string,
  text: string,
  now: Date,
  maxLength: number,
): WishItem[] {
  const value = normalizeWishText(text, maxLength)
  if (!value) return [...list]
  const at = now.toISOString()
  return list.map((item) => (item.id === id ? { ...item, text: value, updatedAt: at } : item))
}

export function removeWish(list: readonly WishItem[], id: string): WishItem[] {
  return list.filter((item) => item.id !== id)
}

export const readWishes = (store: KeyValueStore, eventId: string): WishItem[] =>
  parseWishes(store.getItem(eventSlotKey(eventId, 'wish')))

export const writeWishes = (
  store: KeyValueStore,
  eventId: string,
  items: readonly WishItem[],
): boolean => store.setItem(eventSlotKey(eventId, 'wish'), JSON.stringify({ items }))

/* ---------- 冬至消寒签（旧键、旧结构，只读兼容） ---------- */

export interface LegacyDrawRecord {
  /** 已抽到的签池下标 */
  drawn: number[]
  /** 最近一次抽签的日期 YYYY-MM-DD */
  lastDate: string | null
}

/** 读取旧结构的抽签记录；数据损坏时退化为空记录，绝不抛异常 */
export function readLegacyDraws(store: KeyValueStore, eventId: string): LegacyDrawRecord {
  try {
    const raw = store.getItem(festivalStorageKey(eventId))
    if (!raw) return { drawn: [], lastDate: null }
    const v: unknown = JSON.parse(raw)
    if (!isRecord(v)) return { drawn: [], lastDate: null }
    const drawn = Array.isArray(v.drawn) ? v.drawn.filter(isLegacyIndex) : []
    return { drawn, lastDate: typeof v.lastDate === 'string' ? v.lastDate : null }
  } catch {
    return { drawn: [], lastDate: null }
  }
}

/** 写回旧结构：字段与旧版完全一致，不新增字段、不迁移键 */
export function writeLegacyDraws(
  store: KeyValueStore,
  eventId: string,
  record: LegacyDrawRecord,
): boolean {
  return store.setItem(festivalStorageKey(eventId), JSON.stringify(record))
}

/* ---------- 活动是否有本机记录 ---------- */

/** 活动是否留下过记录（用于活动结束后展示往期记录） */
export function hasEventRecords(store: KeyValueStore, eventId: string): boolean {
  return (
    readLightEntries(store, eventId).length > 0 ||
    readFortuneEntries(store, eventId).length > 0 ||
    readGiftEntries(store, eventId).length > 0 ||
    readWishes(store, eventId).length > 0 ||
    readLegacyDraws(store, eventId).drawn.length > 0
  )
}
