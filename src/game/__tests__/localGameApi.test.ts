import { describe, expect, it } from 'vitest'
import { GAME_ROOT_KEY, createLocalGameApi } from '../api/localGameApi'
import { memoryStore } from '../api/storage'

const setup = (guestId = 'guest-a') => {
  const store = memoryStore()
  let tick = 0
  const api = createLocalGameApi(store, () => new Date(1700000000000 + tick++ * 1000).toISOString(), () => guestId)
  return { store, api }
}

describe('本地 Mock 服务层', () => {
  it('首次进入生成游客会话并持久化', async () => {
    const { api, store } = setup()
    const session = await api.getSession()
    expect(session.guestId).toBe('guest-a')
    expect(session.account).toBeNull()
    expect(store.getItem(`${GAME_ROOT_KEY}:guest-id`)).toBe('guest-a')
  })

  it('再次进入复用同一游客', async () => {
    const store = memoryStore()
    const a = createLocalGameApi(store, () => '2026-01-01T00:00:00.000Z', () => 'guest-a')
    await a.getSession()
    const b = createLocalGameApi(store, () => '2026-01-02T00:00:00.000Z', () => 'guest-b')
    expect((await b.getSession()).guestId).toBe('guest-a')
  })

  it('不同存储之间互不可见（模拟按用户隔离）', async () => {
    const first = setup('guest-a')
    const second = setup('guest-b')
    await first.api.collectClue('clue-half-maple')
    expect((await first.api.getProfile()).collectedClueIds).toEqual(['clue-half-maple'])
    expect((await second.api.getProfile()).collectedClueIds).toEqual([])
  })

  it('只有已发布内容进入发布版本', async () => {
    const { api } = setup()
    const clues = await api.listClues()
    expect(clues.length).toBeGreaterThan(0)
    expect(clues.every((c) => c.status === 'published')).toBe(true)
    expect((await api.listEndings()).every((e) => e.status === 'published')).toBe(true)
    expect((await api.listPendingPlaceholders()).every((p) => p.status === 'pending_author')).toBe(true)
    expect((await api.listCharacters()).length).toBe(8)
  })

  it('收录线索幂等，不重复发放', async () => {
    const { api } = setup()
    const first = await api.collectClue('clue-half-maple')
    expect(first.idempotent).toBe(false)
    const second = await api.collectClue('clue-half-maple')
    expect(second.idempotent).toBe(true)
    const profile = await api.getProfile()
    expect(profile.collectedClueIds).toEqual(['clue-half-maple'])
    expect(profile.stats.cluesCollected).toBe(1)
  })

  it('未发布或不存在的内容不可收录', async () => {
    const { api } = setup()
    await expect(api.collectClue('gap-melody')).rejects.toThrow()
    await expect(api.collectClue('not-exist')).rejects.toThrow()
  })

  it('存档槽位可新建、读取、删除', async () => {
    const { api } = setup()
    await api.collectClue('clue-guqin')
    const save = await api.createSave(1, '落枫山调查前')
    expect(save.slot).toBe(1)
    expect(save.name).toBe('落枫山调查前')
    expect(save.collectedClueIds).toEqual(['clue-guqin'])

    await api.collectClue('clue-stone-gate')
    expect((await api.getProfile()).collectedClueIds).toHaveLength(2)

    await api.loadSave(1)
    expect((await api.getProfile()).collectedClueIds).toEqual(['clue-guqin'])

    await api.deleteSave(1)
    expect(await api.listSaves()).toEqual([])
  })

  it('槽位无效或为空时拒绝操作', async () => {
    const { api } = setup()
    await expect(api.createSave(9)).rejects.toThrow()
    await expect(api.loadSave(2)).rejects.toThrow()
  })

  it('绑定账号为占位流程且不保存邮箱', async () => {
    const { api, store } = setup()
    const result = await api.bindAccount('reader@example.com')
    expect(result.mode).toBe('placeholder')
    expect(JSON.stringify(store.keys())).not.toContain('reader@example.com')
    await expect(api.bindAccount('not-an-email')).rejects.toThrow()
  })

  it('清除数据只清理游戏键，不触碰既有站点数据', async () => {
    const { api, store } = setup()
    store.setItem('qf-rk:letters', '[]')
    store.setItem('qf-rk:reader-pref', '{"size":1,"night":false}')
    await api.collectClue('clue-guqin')
    await api.createSave(2)
    await api.resetAll()
    expect(store.keys().some((k) => k.startsWith(`${GAME_ROOT_KEY}:`))).toBe(false)
    expect(store.getItem('qf-rk:letters')).toBe('[]')
    expect(store.getItem('qf-rk:reader-pref')).toBe('{"size":1,"night":false}')
  })

  it('覆盖已有槽位必须显式 overwrite（与 HTTP 模式一致）', async () => {
    const { api } = setup()
    await api.createSave(1, '第一份')
    await expect(api.createSave(1, '第二份')).rejects.toThrow(/overwrite/)
    const overwritten = await api.createSave(1, '第二份', true)
    expect(overwritten.name).toBe('第二份')
    expect(await api.listSaves()).toHaveLength(1)
  })

  it('本地存储写入失败时明确报错，不静默假装保存成功', async () => {
    const failing = {
      getItem: () => null,
      setItem: () => false,
      removeItem: () => {},
      keys: () => [],
    }
    const api = createLocalGameApi(failing)
    await expect(api.collectClue('clue-guqin')).rejects.toThrow(/本地存储/)
  })
})
