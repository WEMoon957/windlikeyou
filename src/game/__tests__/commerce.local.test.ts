import { describe, expect, it } from 'vitest'
import { createLocalGameApi } from '../api/localGameApi'
import type { GameApi } from '../api/contract'
import { memoryStore } from '../api/storage'

const DAY_MS = 86_400_000
// 东八区 2026-01-01 12:00：取正午时刻，避开跨日边界
const BASE_NOW = '2026-01-01T04:00:00.000Z'

interface SetupOptions {
  commerceDemo?: boolean
  guestId?: string
  now?: string
}

const setup = (options: SetupOptions = {}) => {
  const store = memoryStore()
  const guestId = options.guestId ?? 'guest-a'
  let current = options.now ?? BASE_NOW
  let tick = 0
  // 首个 id 用作游客 id，之后依次作为订单/事件 id
  const api = createLocalGameApi(
    store,
    () => current,
    () => (tick++ === 0 ? guestId : `id-${tick}`),
    { commerceDemo: options.commerceDemo ?? false },
  )
  return {
    store,
    api,
    setNow: (value: string) => {
      current = value
    },
  }
}

/** 下单并完成模拟支付 */
const buy = async (api: GameApi, productCode: string) => {
  const created = await api.createOrder(productCode)
  const paid = await api.mockPayOrder(created.order.id)
  return { created, paid }
}

describe('本地商业化：非演示模式', () => {
  it('目录只含已发布商品，下单/模拟支付/兑换码明确抛错', async () => {
    const { api } = setup({ commerceDemo: false })
    const catalog = await api.listProducts()
    expect(catalog.sandbox).toBe(false)
    expect(catalog.payment).toBe('none')
    expect(catalog.products.map((p) => p.code)).toEqual(['support_small', 'support_medium', 'support_large'])
    expect(catalog.products.every((p) => p.status === 'published')).toBe(true)
    expect(catalog.products.every((p) => p.sandboxOnly === false)).toBe(true)

    await expect(api.createOrder('support_small')).rejects.toThrow(/本地模式不提供真实支付/)
    await expect(api.mockPayOrder('order-any')).rejects.toThrow(/模拟支付仅在演示模式下可用/)
    await expect(api.redeem('ANY-CODE')).rejects.toThrow(/需要真实后端/)
    expect(await api.listOrders()).toEqual([])
  })

  it('所有章节均为 free，权益为空', async () => {
    const { api } = setup({ commerceDemo: false })
    const chapters = await api.listChapters()
    expect(chapters.length).toBeGreaterThan(0)
    expect(chapters.every((c) => c.access?.state === 'free')).toBe(true)
    expect(chapters.every((c) => c.access?.productCode === undefined)).toBe(true)

    expect(await api.getEntitlements()).toEqual({ membership: null, chapters: [], supporter: false })
  })
})

describe('本地商业化：演示模式', () => {
  it('目录包含 draft 商品并标记 sandboxOnly', async () => {
    const { api } = setup({ commerceDemo: true })
    const catalog = await api.listProducts()
    expect(catalog.sandbox).toBe(true)
    expect(catalog.payment).toBe('none')

    const byCode = new Map(catalog.products.map((p) => [p.code, p]))
    for (const code of [
      'chapter_game_4',
      'chapter_game_5',
      'chapter_game_6',
      'membership_monthly',
      'membership_quarterly',
      'membership_yearly',
    ]) {
      expect(byCode.get(code)?.status).toBe('draft')
      expect(byCode.get(code)?.sandboxOnly).toBe(true)
    }
    expect(byCode.get('support_small')?.status).toBe('published')
    expect(byCode.get('support_small')?.sandboxOnly).toBe(false)
  })

  it('下单金额取商品目录，模拟支付后权益到账，重复支付不重复发放且订单可查', async () => {
    const { api } = setup({ commerceDemo: true })

    // 支持者徽章：金额取目录 500 分
    const { created: supportOrder, paid: supportPaid } = await buy(api, 'support_small')
    expect(supportOrder.order.amountCents).toBe(500)
    expect(supportOrder.order.currency).toBe('CNY')
    expect(supportOrder.order.provider).toBe('sandbox')
    expect(supportOrder.order.status).toBe('created')
    expect(supportOrder.order.expiresAt).toBe('2026-01-01T04:30:00.000Z')
    expect(supportOrder.checkout).toEqual({ mode: 'sandbox', payUrl: null })
    expect(supportPaid.alreadyPaid).toBe(false)
    expect(supportPaid.order.status).toBe('paid')
    expect(supportPaid.order.paidAt).toBe(BASE_NOW)
    expect(supportPaid.entitlements.supporter).toBe(true)

    // 章节解锁：金额取目录 1200 分
    const { created: chapterOrder, paid: chapterPaid } = await buy(api, 'chapter_game_4')
    expect(chapterOrder.order.amountCents).toBe(1200)
    expect(chapterPaid.entitlements.chapters).toEqual(['game-4'])

    // 会员：金额取目录 1800 分，到期时间 = 当前时间 + 30 天
    const { created: memberOrder, paid: memberPaid } = await buy(api, 'membership_monthly')
    expect(memberOrder.order.amountCents).toBe(1800)
    expect(memberPaid.alreadyPaid).toBe(false)
    expect(memberPaid.entitlements.membership).toEqual({
      active: true,
      expiresAt: '2026-01-31T04:00:00.000Z',
    })

    // 重复支付同一订单：返回 alreadyPaid，到期时间不被再次顺延
    const repeated = await api.mockPayOrder(memberOrder.order.id)
    expect(repeated.alreadyPaid).toBe(true)
    expect(repeated.entitlements).toEqual(memberPaid.entitlements)

    // 订单列表可查到全部三笔订单（新订单在前）
    const orders = await api.listOrders()
    expect(orders.map((o) => o.id)).toEqual([memberOrder.order.id, chapterOrder.order.id, supportOrder.order.id])
    expect(orders.every((o) => o.status === 'paid')).toBe(true)
    expect(orders.map((o) => o.amountCents)).toEqual([1800, 1200, 500])
  })

  it('章节付费状态：game-4 初始 locked，购买单章后仅该章 granted，game-2/game-3 始终 free', async () => {
    const { api } = setup({ commerceDemo: true })
    const initial = await api.listChapters()
    const before = new Map(initial.map((c) => [c.id, c]))
    expect(before.get('game-4')?.access).toEqual({
      state: 'locked',
      productCode: 'chapter_game_4',
      priceCents: 1200,
      currency: 'CNY',
    })
    expect(before.get('game-5')?.access?.state).toBe('locked')
    expect(before.get('game-6')?.access?.state).toBe('locked')
    expect(before.get('game-2')?.access).toEqual({ state: 'free' })
    expect(before.get('game-3')?.access).toEqual({ state: 'free' })

    await buy(api, 'chapter_game_4')
    const after = await api.listChapters()
    const next = new Map(after.map((c) => [c.id, c]))
    expect(next.get('game-4')?.access?.state).toBe('granted')
    expect(next.get('game-5')?.access?.state).toBe('locked')
    expect(next.get('game-6')?.access?.state).toBe('locked')
    expect(next.get('game-2')?.access).toEqual({ state: 'free' })
    expect(next.get('game-3')?.access).toEqual({ state: 'free' })
  })

  it('购买会员后付费章节同样变为 granted，game-2/game-3 仍为 free', async () => {
    const { api } = setup({ commerceDemo: true })
    await buy(api, 'membership_monthly')
    const chapters = await api.listChapters()
    const byId = new Map(chapters.map((c) => [c.id, c]))
    for (const id of ['game-4', 'game-5', 'game-6']) {
      expect(byId.get(id)?.access?.state).toBe('granted')
    }
    expect(byId.get('game-2')?.access).toEqual({ state: 'free' })
    expect(byId.get('game-3')?.access).toEqual({ state: 'free' })
  })

  it('会员续费顺延：月卡后再买季卡，到期时间在剩余基础上叠加而非覆盖', async () => {
    const { api } = setup({ commerceDemo: true })
    const first = await buy(api, 'membership_monthly')
    expect(first.paid.entitlements.membership).toEqual({
      active: true,
      expiresAt: '2026-01-31T04:00:00.000Z',
    })

    const second = await buy(api, 'membership_quarterly')
    const expected = new Date(new Date('2026-01-31T04:00:00.000Z').getTime() + 90 * DAY_MS).toISOString()
    expect(expected).toBe('2026-05-01T04:00:00.000Z')
    expect(second.paid.entitlements.membership).toEqual({ active: true, expiresAt: expected })
  })
})

describe('本地每日签到', () => {
  it('首日发放心得，同日重复不重复发放，次日连续奖励递增，断签后重置', async () => {
    const { api, setNow } = setup({ commerceDemo: false })

    const initial = await api.getCheckin()
    expect(initial).toEqual({
      date: '2026-01-01',
      checkedToday: false,
      streak: 0,
      nextReward: { code: 'insight', amount: 2 },
      lastCheckinDate: null,
    })

    const first = await api.checkin()
    expect(first.granted).toBe(true)
    expect(first.streak).toBe(1)
    expect(first.resources).toEqual([{ code: 'insight', amount: 2 }])

    // 同一天重复签到：不发奖励，余额不变
    const repeated = await api.checkin()
    expect(repeated.granted).toBe(false)
    expect(repeated.resources).toEqual([{ code: 'insight', amount: 2 }])
    expect(await api.listSkillResources()).toEqual([{ code: 'insight', amount: 2 }])

    // 东八区次日：连续天数 2，奖励 3
    setNow('2026-01-02T04:00:00.000Z')
    const secondDay = await api.checkin()
    expect(secondDay.granted).toBe(true)
    expect(secondDay.streak).toBe(2)
    expect(secondDay.resources).toEqual([{ code: 'insight', amount: 5 }])

    // 断签一天后（跳过 1 月 3 日）：连续天数回到 1，奖励回到 2
    setNow('2026-01-04T04:00:00.000Z')
    const broken = await api.getCheckin()
    expect(broken.streak).toBe(0)
    expect(broken.nextReward).toEqual({ code: 'insight', amount: 2 })
    const reset = await api.checkin()
    expect(reset.granted).toBe(true)
    expect(reset.streak).toBe(1)
    expect(reset.resources).toEqual([{ code: 'insight', amount: 7 }])
  })
})

describe('本地商业化：存储隔离', () => {
  it('两个不同 store 的订单与权益互不可见', async () => {
    const first = setup({ commerceDemo: true, guestId: 'guest-a' })
    const second = setup({ commerceDemo: true, guestId: 'guest-b' })

    const { created, paid } = await buy(first.api, 'chapter_game_4')
    expect(paid.entitlements.chapters).toEqual(['game-4'])
    expect(await first.api.listOrders()).toHaveLength(1)
    expect((await first.api.getEntitlements()).chapters).toEqual(['game-4'])

    expect(await second.api.listOrders()).toEqual([])
    expect(await second.api.getEntitlements()).toEqual({ membership: null, chapters: [], supporter: false })
    await expect(second.api.mockPayOrder(created.order.id)).rejects.toThrow(/订单不存在/)
    const secondChapter = (await second.api.listChapters()).find((c) => c.id === 'game-4')
    expect(secondChapter?.access?.state).toBe('locked')
  })
})
