/** 单机存档备份：导出范围、导入校验与整体替换 */
import { describe, expect, it } from 'vitest'
import { memoryStore } from '../api/storage'
import {
  BACKUP_FORMAT,
  backupFileName,
  exportLocalBackup,
  importLocalBackup,
  isBackupKey,
  parseLocalBackup,
} from '../api/localBackup'

const seed = () =>
  memoryStore({
    'qf-game:guest-id': 'guest-a',
    'qf-game:guest-created-at': '2026-01-01T00:00:00.000Z',
    'qf-game:guest-a:profile': JSON.stringify({ currentChapterId: 'game-2', currentNodeId: 'n1', variables: { trust: 3 } }),
    'qf-game:guest-a:saves': JSON.stringify([{ slot: 1, name: '存档 1' }]),
    'qf-game:guest-a:endings': JSON.stringify(['end-a']),
    'qf-game:guest-a:completed-chapters': JSON.stringify(['game-2']),
    'qf-game:guest-a:skills': JSON.stringify({ ruokui_silver_needle: { level: 2 } }),
    'qf-game:guest-a:resources': JSON.stringify({ insight: 5 }),
    'qf-game:guest-a:checkins': JSON.stringify([{ date: '2026-01-01', streak: 1 }]),
    // 站点与音乐数据不属于游戏存档
    'qf-rk:letters': '[]',
    'qf-bgm:volume': '0.7',
  })

describe('导出', () => {
  it('只导出游戏数据，不含站点与音乐数据', () => {
    const backup = exportLocalBackup(seed(), () => '2026-12-31T00:00:00.000Z')
    expect(backup).not.toBeNull()
    expect(backup?.format).toBe(BACKUP_FORMAT)
    expect(Object.keys(backup?.data ?? {}).sort()).toEqual([
      'qf-game:guest-a:checkins',
      'qf-game:guest-a:completed-chapters',
      'qf-game:guest-a:endings',
      'qf-game:guest-a:profile',
      'qf-game:guest-a:resources',
      'qf-game:guest-a:saves',
      'qf-game:guest-a:skills',
      'qf-game:guest-created-at',
      'qf-game:guest-id',
    ])
    expect(JSON.stringify(backup)).not.toContain('qf-rk:')
    expect(JSON.stringify(backup)).not.toContain('qf-bgm:')
  })

  it('没有任何游戏数据时返回 null', () => {
    expect(exportLocalBackup(memoryStore({ 'qf-rk:letters': '[]' }))).toBeNull()
  })

  it('键名白名单', () => {
    expect(isBackupKey('qf-game:guest-id')).toBe(true)
    expect(isBackupKey('qf-game:guest-a:profile')).toBe(true)
    expect(isBackupKey('qf-game:guest-a:unknown')).toBe(false)
    expect(isBackupKey('qf-rk:letters')).toBe(false)
    expect(isBackupKey('qf-game:../evil')).toBe(false)
  })
})

describe('导入', () => {
  it('导出再导入后数据完全一致，且不触碰站点数据', () => {
    const source = seed()
    const backup = exportLocalBackup(source)!
    const target = memoryStore({
      'qf-game:guest-id': 'other',
      'qf-game:other:profile': JSON.stringify({ currentNodeId: 'old' }),
      'qf-rk:letters': '[]',
    })

    const parsed = parseLocalBackup(JSON.stringify(backup))
    expect(parsed.ok).toBe(true)
    if (!parsed.ok) return

    const result = importLocalBackup(target, parsed.backup)
    expect(result.written).toBe(Object.keys(backup.data).length)
    // 备份里没有的旧档案被清掉；游客 id 会被备份里的值覆盖，不计入「清理」
    expect(result.removed).toBe(1)
    expect(target.getItem('qf-game:guest-id')).toBe('guest-a')
    expect(target.getItem('qf-game:guest-a:profile')).toBe(backup.data['qf-game:guest-a:profile'])
    expect(target.getItem('qf-game:other:profile')).toBeNull()
    expect(target.getItem('qf-rk:letters')).toBe('[]')
  })

  it('非法文件一律拒绝并说明原因', () => {
    expect(parseLocalBackup('not json')).toEqual({ ok: false, reason: '不是合法的 JSON 文件' })
    expect(parseLocalBackup('[]')).toEqual({ ok: false, reason: '备份文件结构不正确' })
    expect(parseLocalBackup(JSON.stringify({ format: 'other', version: 1, data: {} }))).toEqual({
      ok: false,
      reason: '不是本应用的存档备份文件',
    })
    expect(parseLocalBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 99, data: {} })).ok).toBe(false)
    expect(parseLocalBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, data: {} }))).toEqual({
      ok: false,
      reason: '备份文件里没有任何存档数据',
    })
    expect(
      parseLocalBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, data: { 'qf-rk:letters': '[]' } })),
    ).toEqual({ ok: false, reason: '备份文件包含未知数据键：qf-rk:letters' })
    expect(
      parseLocalBackup(
        JSON.stringify({ format: BACKUP_FORMAT, version: 1, data: { 'qf-game:guest-id': 'g', 'qf-game:guest-a:profile': 'oops' } }),
      ).ok,
    ).toBe(false)
    expect(parseLocalBackup(JSON.stringify({ format: BACKUP_FORMAT, version: 1, data: { 'qf-game:guest-a:profile': '{}' } }))).toEqual({
      ok: false,
      reason: '备份文件缺少玩家标识',
    })
  })

  it('文件名带时间戳', () => {
    expect(backupFileName(new Date(2026, 11, 31, 10, 30))).toBe('qiufeng-save-20261231-1030.json')
  })
})
