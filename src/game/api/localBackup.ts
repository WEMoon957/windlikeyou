/**
 * 单机存档备份：把本机 qf-game:* 数据导出成一个 JSON 文件，之后可以再导入回来。
 *
 * 单机模式没有云端存档，清除浏览器数据 / 卸载应用就等于丢进度，
 * 所以必须给玩家一个「自己把存档存成文件」的办法。
 *
 * 约定：
 * - 只读写 `qf-game:` 前缀的键，绝不触碰站点数据（`qf-rk:`）与音乐设置（`qf-bgm:`）；
 * - 导入只接受白名单键名与合法 JSON，避免把任意内容写进存储；
 * - 导入是「整体替换」：文件里没有的本机游戏键会被清掉，保证恢复结果与备份时一致。
 */
import { GAME_ROOT_KEY } from './localGameApi'
import type { KeyValueStore } from './storage'

export const BACKUP_FORMAT = 'qf-game-backup'
export const BACKUP_VERSION = 1

export interface LocalBackupFile {
  format: typeof BACKUP_FORMAT
  version: typeof BACKUP_VERSION
  exportedAt: string
  /** 键 → 原始 JSON 字符串（不做二次解析，导出即原样） */
  data: Record<string, string>
}

/** 允许出现在备份里的键：两个全局键 + 某个游客主体下的已知数据键 */
const GLOBAL_KEYS = new Set([`${GAME_ROOT_KEY}:guest-id`, `${GAME_ROOT_KEY}:guest-created-at`])
const GUEST_KEY_RE = new RegExp(
  `^${GAME_ROOT_KEY}:[A-Za-z0-9_-]{1,80}:(profile|saves|skills|resources|endings|completed-chapters|checkins|orders|entitlements)$`,
)

const MAX_KEYS = 200
const MAX_BYTES = 2 * 1024 * 1024

export const isBackupKey = (key: string): boolean => GLOBAL_KEYS.has(key) || GUEST_KEY_RE.test(key)

/** 导出本机游戏数据；没有任何游戏数据时返回 null */
export function exportLocalBackup(
  store: KeyValueStore,
  now: () => string = () => new Date().toISOString(),
): LocalBackupFile | null {
  const data: Record<string, string> = {}
  let bytes = 0
  for (const key of store.keys()) {
    if (!key.startsWith(`${GAME_ROOT_KEY}:`)) continue
    if (!isBackupKey(key)) continue
    const value = store.getItem(key)
    if (value === null) continue
    bytes += key.length + value.length
    if (Object.keys(data).length >= MAX_KEYS || bytes > MAX_BYTES) break
    data[key] = value
  }
  // 只有游客 id 没有实际进度时也允许导出（空存档也是合法备份）
  if (Object.keys(data).length === 0) return null
  return { format: BACKUP_FORMAT, version: BACKUP_VERSION, exportedAt: now(), data }
}

export type ParseResult = { ok: true; backup: LocalBackupFile } | { ok: false; reason: string }

const isJson = (value: string): boolean => {
  try {
    JSON.parse(value)
    return true
  } catch {
    return false
  }
}

/** 解析并校验备份文件内容；不合法时说明原因，绝不抛异常 */
export function parseLocalBackup(text: string): ParseResult {
  if (text.length > MAX_BYTES) return { ok: false, reason: '备份文件过大（超过 2 MB）' }
  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return { ok: false, reason: '不是合法的 JSON 文件' }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, reason: '备份文件结构不正确' }
  }
  const file = parsed as Record<string, unknown>
  if (file.format !== BACKUP_FORMAT) return { ok: false, reason: '不是本应用的存档备份文件' }
  if (file.version !== BACKUP_VERSION) return { ok: false, reason: `不支持的备份版本：${String(file.version)}` }

  const data = file.data
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, reason: '备份文件缺少数据段' }
  }
  const entries = Object.entries(data as Record<string, unknown>)
  if (entries.length === 0) return { ok: false, reason: '备份文件里没有任何存档数据' }
  if (entries.length > MAX_KEYS) return { ok: false, reason: '备份文件条目过多' }

  const out: Record<string, string> = {}
  for (const [key, value] of entries) {
    if (!isBackupKey(key)) return { ok: false, reason: `备份文件包含未知数据键：${key}` }
    if (typeof value !== 'string' || value.length === 0) {
      return { ok: false, reason: `数据键 ${key} 的内容无效` }
    }
    // 游客 id 与创建时间是纯字符串；其余键必须是合法 JSON
    if (!GLOBAL_KEYS.has(key) && !isJson(value)) {
      return { ok: false, reason: `数据键 ${key} 的内容不是合法 JSON` }
    }
    out[key] = value
  }
  if (!out[`${GAME_ROOT_KEY}:guest-id`]) return { ok: false, reason: '备份文件缺少玩家标识' }

  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: typeof file.exportedAt === 'string' ? file.exportedAt : '',
      data: out,
    },
  }
}

/** 整体替换本机游戏数据；返回写入与清理的键数量。写入失败（配额满）时抛错，调用方需提示玩家 */
export function importLocalBackup(store: KeyValueStore, backup: LocalBackupFile): { written: number; removed: number } {
  const keep = new Set(Object.keys(backup.data))
  let removed = 0
  for (const key of store.keys()) {
    if (!key.startsWith(`${GAME_ROOT_KEY}:`)) continue
    if (keep.has(key)) continue
    store.removeItem(key)
    removed += 1
  }
  let written = 0
  for (const [key, value] of Object.entries(backup.data)) {
    if (!store.setItem(key, value)) {
      throw new Error('本地存储写入失败（可能已满或被禁用），导入没有完成')
    }
    written += 1
  }
  return { written, removed }
}

/** 备份文件名：qiufeng-save-20261231-1030.json */
export const backupFileName = (now: Date = new Date()): string => {
  const pad = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`
  return `qiufeng-save-${stamp}.json`
}
