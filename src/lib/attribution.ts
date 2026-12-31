/**
 * 渠道归因：从落地页 URL 提取 utm_source / utm_medium / utm_campaign，
 * 并在同一会话内只保留第一次触点（sessionStorage + 页面内内存兜底）。
 *
 * 约束：
 * - 只认这三个 utm 参数，其他查询参数一律忽略；
 * - 值裁剪到 100 字符，形似邮箱 / 手机号的值直接丢弃，避免 PII 进入埋点；
 * - 不读取也不写入 Cookie；
 * - sessionStorage 不可用（隐私模式）时静默降级为仅当次页面内有效，不抛错。
 */

export const ATTRIBUTION_STORAGE_KEY = 'qf-attribution:first-touch'

const UTM_SOURCE = 'utm_source'
const UTM_MEDIUM = 'utm_medium'
const UTM_CAMPAIGN = 'utm_campaign'

const MAX_VALUE_LENGTH = 100
const DIRECT_SOURCE = '(direct)'
const NONE_MEDIUM = '(none)'

export interface Attribution {
  source: string
  medium: string
  campaign: string
}

/** sessionStorage 中保存的首次触点记录 */
export interface StoredAttribution extends Attribution {
  landingPath: string
  ts: string
}

/** 邮箱：形如 local@domain.tld */
const EMAIL_PATTERN = /^\S+@\S+\.\S+$/
/** 手机号：中国大陆手机（允许 +86 前缀与空格 / 连字符分隔），或带 + 的国际号码 */
const PHONE_PATTERN = /^(?:\+?86[\s-]?)?1[3-9]\d[\s-]?\d{4}[\s-]?\d{4}$|^\+\d[\d\s-]{6,14}\d$/

/** 清洗单个归因值：去首尾空白、限长 100、丢弃形似邮箱或手机号的内容；无效返回 null */
export function sanitizeValue(v: string): string | null {
  const trimmed = v.trim()
  if (!trimmed) return null
  if (EMAIL_PATTERN.test(trimmed) || PHONE_PATTERN.test(trimmed)) return null
  return trimmed.slice(0, MAX_VALUE_LENGTH)
}

/** 解析查询串里的三个 utm 参数；缺失或无效时回落到 (direct) / (none) */
export function parseAttribution(search: string): Attribution {
  const params = new URLSearchParams(search)
  return {
    source: sanitizeValue(params.get(UTM_SOURCE) ?? '') ?? DIRECT_SOURCE,
    medium: sanitizeValue(params.get(UTM_MEDIUM) ?? '') ?? NONE_MEDIUM,
    campaign: sanitizeValue(params.get(UTM_CAMPAIGN) ?? '') ?? NONE_MEDIUM,
  }
}

interface LocationLike {
  search: string
  hash: string
  pathname: string
}

function readLocation(): LocationLike {
  if (typeof window === 'undefined' || !window.location) {
    return { search: '', hash: '', pathname: '/' }
  }
  return {
    search: window.location.search ?? '',
    hash: window.location.hash ?? '',
    pathname: window.location.pathname ?? '/',
  }
}

/** HashRouter 下 utm 可能在 #/game/story?utm_source=... 的 hash 查询串里 */
function hashQuery(hash: string): string {
  const idx = hash.indexOf('?')
  return idx >= 0 ? hash.slice(idx + 1) : ''
}

function currentSearch(loc: LocationLike): string {
  const inHash = hashQuery(loc.hash)
  if (!loc.search) return inHash
  if (!inHash) return loc.search
  // 普通查询串在前、hash 查询串在后；URLSearchParams 遇到重名键取先出现的那个
  return loc.search + '&' + inHash
}

function landingPathOf(loc: LocationLike): string {
  if (loc.hash.startsWith('#/')) return loc.hash.slice(1).split('?')[0] || '/'
  return loc.pathname || '/'
}

function getSessionStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) return window.sessionStorage
  } catch {
    /* 隐私模式下访问 sessionStorage 本身可能抛错：按不可用处理 */
  }
  return null
}

function isStoredAttribution(value: unknown): value is StoredAttribution {
  if (!value || typeof value !== 'object') return false
  const v = value as Record<string, unknown>
  return (
    typeof v.source === 'string' &&
    typeof v.medium === 'string' &&
    typeof v.campaign === 'string' &&
    typeof v.landingPath === 'string' &&
    typeof v.ts === 'string'
  )
}

function normalizeStored(record: StoredAttribution): StoredAttribution {
  return {
    source: sanitizeValue(record.source) ?? DIRECT_SOURCE,
    medium: sanitizeValue(record.medium) ?? NONE_MEDIUM,
    campaign: sanitizeValue(record.campaign) ?? NONE_MEDIUM,
    landingPath: record.landingPath.slice(0, 200),
    ts: record.ts,
  }
}

function toAttribution(record: Attribution): Attribution {
  return { source: record.source, medium: record.medium, campaign: record.campaign }
}

/** 页面内缓存：存储不可用时仍保证「当次页面内有效」 */
let memoryRecord: StoredAttribution | null = null

/**
 * 记录首次触点：同一会话内只写第一次，后续调用直接返回已有记录（不覆盖）。
 * 首次触点来自 sessionStorage；没有时按当前地址解析并写入。
 */
export function captureAttribution(): Attribution {
  if (memoryRecord) return toAttribution(memoryRecord)

  const storage = getSessionStorage()
  if (storage) {
    try {
      const raw = storage.getItem(ATTRIBUTION_STORAGE_KEY)
      if (raw) {
        const parsed: unknown = JSON.parse(raw)
        if (isStoredAttribution(parsed)) {
          memoryRecord = normalizeStored(parsed)
          return toAttribution(memoryRecord)
        }
      }
    } catch {
      /* 读取或解析失败：按无记录处理，重新生成 */
    }
  }

  const loc = readLocation()
  const record: StoredAttribution = {
    ...parseAttribution(currentSearch(loc)),
    landingPath: landingPathOf(loc),
    ts: new Date().toISOString(),
  }
  memoryRecord = record

  if (storage) {
    try {
      storage.setItem(ATTRIBUTION_STORAGE_KEY, JSON.stringify(record))
    } catch {
      /* 配额满或被禁用：本次页面内仍以内存记录为准 */
    }
  }
  return toAttribution(record)
}

/** 埋点用归因属性：固定只有 utm_source / utm_medium / utm_campaign 三个字符串键 */
export function attributionProps(): Record<string, string> {
  const a = captureAttribution()
  return {
    [UTM_SOURCE]: a.source,
    [UTM_MEDIUM]: a.medium,
    [UTM_CAMPAIGN]: a.campaign,
  }
}
