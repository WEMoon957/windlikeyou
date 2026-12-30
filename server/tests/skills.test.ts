/** 技能系统：剧情解锁、资源升级、数值联动与幂等 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createClient, createTestContext, errorCode, idemKey } from './helpers'
import type { TestClient, TestContext } from './helpers'
import {
  skillNumbers as serverSkillNumbers,
  skillVariables as serverSkillVariables,
} from '../src/modules/skills/values'
import type { Scalar } from '../src/modules/advance/engine'
import {
  skillNumbers as clientSkillNumbers,
  skillVariables as clientSkillVariables,
} from '../../src/game/engine/skills'
import { ConditionSchema, EffectSchema } from '../src/modules/author/schemas'

let ctx: TestContext

beforeAll(async () => {
  ctx = await createTestContext()
}, 120_000)

afterAll(async () => {
  await ctx.close()
})

const guest = async (): Promise<TestClient & { userId: string }> => {
  const c = createClient(ctx)
  const session = await c.request('POST', '/api/game/session')
  expect(session.status).toBe(200)
  return Object.assign(c, { userId: session.body.guestId })
}

const body = (nodeId: string, action: { type: 'choice' | 'continue' | 'interact'; targetId?: string }) => ({
  chapterId: 'ch1',
  chapterVersion: 1,
  nodeId,
  action,
})

const advance = (c: TestClient, key: string, payload: unknown) =>
  c.request('POST', '/api/game/me/advance', { key, body: payload })

const upgrade = (c: TestClient, key: string, code: string, extra: Record<string, unknown> = {}) =>
  c.request('POST', `/api/game/me/skills/${code}/upgrade`, { key, body: extra })

/** 推进到取得线索的节点：条件解锁与关键节点解锁同时生效 */
const walkToClue = async (c: TestClient) => {
  await advance(c, idemKey('s'), body('start', { type: 'continue' }))
  await advance(c, idemKey('s'), body('mid', { type: 'choice', targetId: 'ask' }))
  await advance(c, idemKey('s'), body('ask', { type: 'continue' }))
  return advance(c, idemKey('s'), body('mid', { type: 'interact', targetId: 'take' }))
}

describe('技能系统', () => {
  it('技能目录公开可读；未获得的技能不出现在玩家技能列表', async () => {
    const c = await guest()

    const catalog = await c.request('GET', '/api/game/skills')
    expect(catalog.status).toBe(200)
    expect(catalog.body.map((s: any) => s.id)).toEqual([
      'test_offense',
      'test_effect',
      'test_locked',
      'test_skill_gate',
    ])
    expect(catalog.body[0]).toMatchObject({
      name: '测试技能',
      resourceCode: 'insight',
      maxLevel: 3,
    })
    expect(catalog.body[0].levels).toEqual([
      { level: 1, damage: 10, heal: 0, cooldown: 3, cost: 0 },
      { level: 2, damage: 16, heal: 0, cooldown: 2, cost: 2 },
      { level: 3, damage: 24, heal: 0, cooldown: 1, cost: 5 },
    ])

    expect((await c.request('GET', '/api/game/me/skills')).body).toEqual([])
    expect((await c.request('GET', '/api/game/me/resources')).body).toEqual([])
  })

  it('推进剧情：条件解锁与关键节点解锁同时生效，资源按剧情发放', async () => {
    const c = await guest()
    const took = await walkToClue(c)

    expect(took.body.events).toContainEqual({ type: 'skill_unlocked', skillId: 'test_offense' })
    expect(took.body.events).toContainEqual({ type: 'skill_unlocked', skillId: 'test_effect' })
    expect(took.body.events).toContainEqual({ type: 'resource_granted', code: 'insight', amount: 1 })

    const skills = (await c.request('GET', '/api/game/me/skills')).body
    const test = skills.find((s: any) => s.skillId === 'test_offense')
    // trust = 10：伤害 10 + 10 × 2 = 30（与角色数值体系联动）
    expect(test).toMatchObject({
      level: 1,
      maxLevel: 3,
      damage: 30,
      heal: 0,
      cooldown: 3,
      nextCost: 2,
      canUpgrade: true,
    })
    const byEffect = skills.find((s: any) => s.skillId === 'test_effect')
    expect(byEffect).toMatchObject({ level: 1, damage: 0, heal: 15, cooldown: 4 })
    // has_skill 条件：掌握「银针渡厄」后自动解锁「技能解锁技能」
    expect(skills.find((s: any) => s.skillId === 'test_skill_gate')).toMatchObject({ level: 1 })

    // 心得 = 询问 3 + 查证 1
    expect((await c.request('GET', '/api/game/me/resources')).body).toEqual([{ code: 'insight', amount: 4 }])
  })

  it('升级消耗资源、提升数值并把派生数值写回玩家变量', async () => {
    const c = await guest()
    await walkToClue(c)

    const key = idemKey('u')
    const upgraded = await upgrade(c, key, 'test_offense')
    expect(upgraded.status).toBe(200)
    expect(upgraded.body.skill).toMatchObject({
      skillId: 'test_offense',
      level: 2,
      damage: 36,
      cooldown: 2,
      nextCost: 5,
    })
    expect(upgraded.body.resources).toEqual([{ code: 'insight', amount: 2 }])

    // 派生数值写回玩家变量：剧情条件即可读取技能数值
    const profile = (await c.request('GET', '/api/game/me/profile')).body
    expect(profile.variables.skill_test_offense_damage).toBe(36)
    expect(profile.variables.skill_test_offense_cooldown).toBe(2)
    expect(profile.variables.skill_test_offense_level).toBe(2)

    // 幂等重放：同一把钥匙不会重复扣费
    const replay = await upgrade(c, key, 'test_offense')
    expect(replay.status).toBe(200)
    expect(replay.headers.get('x-idempotent-replay')).toBe('true')
    expect(replay.body.idempotent).toBe(true)
    expect(replay.body.skill.level).toBe(2)
    expect((await c.request('GET', '/api/game/me/resources')).body).toEqual([{ code: 'insight', amount: 2 }])
  })

  it('资源不足、未获得与已满级都被拒绝', async () => {
    const c = await guest()
    await walkToClue(c)

    // 未获得：没有解锁条件的技能
    const notOwned = await upgrade(c, idemKey('n'), 'test_locked')
    expect(notOwned.status).toBe(409)
    expect(errorCode(notOwned)).toBe('SKILL_NOT_OWNED')

    // 资源不足：升到 2 级消耗 2 点（现有 4 点），再升 3 级需要 5 点而只剩 2 点
    expect((await upgrade(c, idemKey('p0'), 'test_offense')).body.skill.level).toBe(2)
    const poor = await upgrade(c, idemKey('p'), 'test_offense')
    expect(poor.status).toBe(409)
    expect(errorCode(poor)).toBe('INSUFFICIENT_RESOURCE')

    // 满级
    await ctx.db.query('UPDATE player_resources SET amount = 100 WHERE user_id = $1 AND code = $2', [
      c.userId,
      'insight',
    ])
    // 补足资源后升到满级
    expect((await upgrade(c, idemKey('m1'), 'test_offense')).body.skill.level).toBe(3)
    const maxed = await upgrade(c, idemKey('m2'), 'test_offense')
    expect(maxed.status).toBe(409)
    expect(errorCode(maxed)).toBe('SKILL_MAX_LEVEL')

    // 不存在的技能：code 格式合法但库里没有
    const unknown = await upgrade(c, idemKey('x'), 'unknown_skill')
    expect(unknown.status).toBe(404)
    expect(errorCode(unknown)).toBe('SKILL_NOT_FOUND')

    // code 格式非法：参数校验直接拒绝
    const invalid = await upgrade(c, idemKey('y'), 'Skill-Unknown')
    expect(invalid.status).toBe(400)
    expect(errorCode(invalid)).toBe('VALIDATION_FAILED')
  })

  it('读档后派生数值按当前技能等级重算，不会沿用存档快照里的旧值', async () => {
    const c = await guest()
    await walkToClue(c)

    // 1 级时存档：快照里的派生数值是 1 级的
    expect(
      (await c.request('PUT', '/api/game/me/saves/1', { key: idemKey('sv'), body: { name: '技能存档' } })).status,
    ).toBe(200)

    expect((await upgrade(c, idemKey('up'), 'test_offense')).body.skill.level).toBe(2)

    const loaded = await c.request('POST', '/api/game/me/saves/1/load', { key: idemKey('ld'), body: {} })
    expect(loaded.status).toBe(200)

    const profile = (await c.request('GET', '/api/game/me/profile')).body
    // trust 仍是存档时的 10，但派生数值必须按 2 级重算：16 + 10 × 2 = 36
    expect(profile.variables.trust).toBe(10)
    expect(profile.variables.skill_test_offense_level).toBe(2)
    expect(profile.variables.skill_test_offense_damage).toBe(36)
    expect(profile.variables.skill_test_offense_cooldown).toBe(2)
  })

  it('升级接口不接受客户端传入的等级或费用', async () => {
    const c = await guest()
    await walkToClue(c)

    const bad = await upgrade(c, idemKey('v'), 'test_offense', { level: 9, cost: 0 })
    expect(bad.status).toBe(400)
    expect(errorCode(bad)).toBe('VALIDATION_FAILED')
  })

  it('未登录不能读写玩家技能', async () => {
    const anon = createClient(ctx)
    expect((await anon.request('GET', '/api/game/me/skills')).status).toBe(401)
    expect((await anon.request('GET', '/api/game/me/resources')).status).toBe(401)
    expect((await anon.request('POST', '/api/game/me/skills/test_offense/upgrade', { key: idemKey('a'), body: {} })).status).toBe(401)
  })

  it('作者接口的条件与效果白名单包含技能相关类型', () => {
    expect(
      ConditionSchema.parse({ kind: 'has_skill', subject: 'test_offense', operator: 'eq', value: true }),
    ).toMatchObject({ kind: 'has_skill' })
    expect(EffectSchema.parse({ kind: 'unlock_skill', subject: 'test_offense' })).toMatchObject({
      kind: 'unlock_skill',
    })
    expect(
      EffectSchema.parse({ kind: 'grant_resource', subject: 'insight', value: 2 }),
    ).toMatchObject({ kind: 'grant_resource' })
  })

  it('前端与服务端的技能数值实现语义一致', () => {
    const levels = [
      { level: 1, damage: 10, heal: 0, cooldown: 3, cost: 0 },
      { level: 2, damage: 16, heal: 0, cooldown: 2, cost: 2 },
    ]
    const serverConfig = { levels, powerVariable: 'trust', damagePowerWeight: 2, healPowerWeight: 0 }
    const clientConfig = {
      id: 'test_offense',
      levels,
      powerVariable: 'trust',
      damagePowerWeight: 2,
      healPowerWeight: 0,
    }
    const variableSets: Record<string, Scalar>[] = [{}, { trust: 0 }, { trust: 3 }, { trust: 10 }, { trust: 'x' }]
    for (const variables of variableSets) {
      for (const level of [1, 2]) {
        expect(serverSkillNumbers(serverConfig, level, variables)).toEqual(
          clientSkillNumbers(clientConfig, level, variables),
        )
        expect(serverSkillVariables('test_offense', serverConfig, level, variables)).toEqual(
          clientSkillVariables(clientConfig, level, variables),
        )
      }
    }
  })
})
