/** 本机数据采集：只读 qf-game:*，生成迁移上传体 */
import { describe, expect, it } from 'vitest'
import { collectLocalMigrationPayload } from '../api/localMigration'
import { memoryStore } from '../api/storage'

const guestId = '11111111-1111-4111-8111-111111111111'
const profileKey = `qf-game:${guestId}:profile`
const savesKey = `qf-game:${guestId}:saves`

describe('本机数据采集', () => {
  it('读取档案与存档，生成上传体', () => {
    const store = memoryStore({
      'qf-game:guest-id': guestId,
      [profileKey]: JSON.stringify({
        collectedClueIds: ['clue-a'],
        variables: { trust: 5, flag: true },
        currentChapterId: 'game-1',
        currentNodeId: 'scene-ruyi',
      }),
      [savesKey]: JSON.stringify([
        {
          slot: 1,
          name: '本地存档',
          chapterId: 'game-1',
          nodeId: 'scene-ruyi',
          variables: { trust: 5 },
          collectedClueIds: ['clue-b'],
        },
      ]),
      'qf-rk:letters': '不应被读取',
    })

    expect(collectLocalMigrationPayload(store)).toEqual({
      sourceGuestId: guestId,
      profile: {
        collectedClueIds: ['clue-a'],
        variables: { trust: 5, flag: true },
        currentChapterId: 'game-1',
        currentNodeId: 'scene-ruyi',
      },
      saves: [
        {
          slot: 1,
          name: '本地存档',
          chapterId: 'game-1',
          nodeId: 'scene-ruyi',
          variables: { trust: 5 },
          collectedClueIds: ['clue-b'],
        },
      ],
      skills: [],
      resources: [],
    })
  })

  it('技能与资源一并采集，非法条目被丢弃', () => {
    const store = memoryStore({
      'qf-game:guest-id': guestId,
      [`qf-game:${guestId}:skills`]: JSON.stringify([
        { skillId: 'ruokui_silver_needle', level: 2 },
        { skillId: 'Bad-Id', level: 1 },
        { skillId: 'ruokui_qingling_pill', level: 0 },
      ]),
      [`qf-game:${guestId}:resources`]: JSON.stringify([
        { code: 'insight', amount: 12 },
        { code: 'insight', amount: -1 },
      ]),
    })

    const payload = collectLocalMigrationPayload(store)
    expect(payload?.skills).toEqual([{ skillId: 'ruokui_silver_needle', level: 2 }])
    expect(payload?.resources).toEqual([{ code: 'insight', amount: 12 }])
  })

  it('没有游客 ID 或没有可迁移内容时返回 null', () => {
    expect(collectLocalMigrationPayload(memoryStore())).toBeNull()
    expect(collectLocalMigrationPayload(memoryStore({ 'qf-game:guest-id': guestId }))).toBeNull()
    expect(
      collectLocalMigrationPayload(
        memoryStore({ 'qf-game:guest-id': guestId, [profileKey]: JSON.stringify({ collectedClueIds: [] }) }),
      ),
    ).toBeNull()
  })

  it('丢弃非法变量名、非标量值与越界槽位，避免整份数据被服务端拒绝', () => {
    const store = memoryStore({
      'qf-game:guest-id': guestId,
      [profileKey]: JSON.stringify({
        collectedClueIds: ['clue-a', 42, 'clue-b'],
        variables: { trust: 5, 'Bad Name': 1, nested: { a: 1 } },
        currentChapterId: 123,
      }),
      [savesKey]: JSON.stringify([
        { slot: 0, name: '越界', collectedClueIds: [] },
        { slot: 2, name: 'x'.repeat(60), variables: {}, collectedClueIds: [] },
      ]),
    })

    const payload = collectLocalMigrationPayload(store)
    expect(payload?.profile).toEqual({
      collectedClueIds: ['clue-a', 'clue-b'],
      variables: { trust: 5 },
      currentChapterId: null,
      currentNodeId: null,
    })
    expect(payload?.saves).toEqual([
      { slot: 2, name: 'x'.repeat(40), chapterId: null, nodeId: null, variables: {}, collectedClueIds: [] },
    ])
  })

  it('损坏的 JSON 不抛错', () => {
    const store = memoryStore({
      'qf-game:guest-id': guestId,
      [profileKey]: '{不是 JSON',
      [savesKey]: 'null',
    })
    expect(collectLocalMigrationPayload(store)).toBeNull()
  })
})
