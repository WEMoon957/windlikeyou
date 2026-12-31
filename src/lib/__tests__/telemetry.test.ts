import { describe, expect, it } from 'vitest'
import { createTelemetry } from '../telemetry'
import type { TelemetryEvent, TelemetryOptions } from '../telemetry'

interface SentBatch {
  endpoint: string
  body: string
  parsed: { events: TelemetryEvent[] }
}

const BASE_NOW = new Date('2026-01-01T00:00:00.000Z')

const setup = (options: TelemetryOptions = {}) => {
  const sent: SentBatch[] = []
  const telemetry = createTelemetry({
    endpoint: '/api/game/telemetry',
    flushIntervalMs: 60_000,
    now: () => BASE_NOW,
    transport: async (endpoint, body) => {
      sent.push({ endpoint, body, parsed: JSON.parse(body) as { events: TelemetryEvent[] } })
    },
    ...options,
  })
  return { telemetry, sent }
}

// 等待 track 内部自动触发的异步上报完成（transport 为异步函数，需要让出事件循环）
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))

describe('埋点上报', () => {
  it('攒够 batchSize 自动上报，body 为 { events: [...] }，事件带 ts 且 props/chapterId 按需出现', async () => {
    const { telemetry, sent } = setup({ batchSize: 3 })

    telemetry.track('page_view', {})
    telemetry.track('chapter_start', { chapter: 'game-2', step: 1 }, 'game-2')
    telemetry.track('checkin', { streak: 2, member: false })

    // 达到批次阈值后事件立即出队，等待 transport 完成
    expect(telemetry.pending()).toEqual([])
    await settle()

    expect(sent).toHaveLength(1)
    expect(sent[0].endpoint).toBe('/api/game/telemetry')
    expect(Object.keys(sent[0].parsed)).toEqual(['events'])
    expect(sent[0].parsed.events).toEqual([
      { name: 'page_view', ts: '2026-01-01T00:00:00.000Z' },
      {
        name: 'chapter_start',
        ts: '2026-01-01T00:00:00.000Z',
        chapterId: 'game-2',
        props: { chapter: 'game-2', step: 1 },
      },
      {
        name: 'checkin',
        ts: '2026-01-01T00:00:00.000Z',
        props: { streak: 2, member: false },
      },
    ])
    // 空 props 与未提供 chapterId 时，字段不出现
    expect('props' in sent[0].parsed.events[0]).toBe(false)
    expect('chapterId' in sent[0].parsed.events[0]).toBe(false)
    expect('chapterId' in sent[0].parsed.events[2]).toBe(false)
  })

  it('flush() 立即上报并清空队列，pending() 可读当前队列，空队列不重复上报', async () => {
    const { telemetry, sent } = setup({ batchSize: 10, endpoint: '/custom/telemetry' })
    telemetry.track('page_view')
    telemetry.track('share', { channel: 'wechat' })

    expect(telemetry.pending().map((e) => e.name)).toEqual(['page_view', 'share'])
    expect(sent).toHaveLength(0)

    await telemetry.flush()
    expect(telemetry.pending()).toEqual([])
    expect(sent).toHaveLength(1)
    expect(sent[0].endpoint).toBe('/custom/telemetry')
    expect(sent[0].parsed.events.map((e) => e.name)).toEqual(['page_view', 'share'])

    await telemetry.flush()
    expect(sent).toHaveLength(1)
    await settle()
  })

  it('非法事件名被丢弃，enabled: false 时不产生任何上报', async () => {
    const { telemetry, sent } = setup({ batchSize: 10 })
    for (const bad of ['Bad Name', '1st_event', '_leading', 'a', 'x'.repeat(65), 'has-dash', '中文']) {
      telemetry.track(bad)
    }
    expect(telemetry.pending()).toEqual([])

    telemetry.track('valid_event')
    expect(telemetry.pending().map((e) => e.name)).toEqual(['valid_event'])
    await telemetry.flush()
    expect(sent).toHaveLength(1)
    expect(sent[0].parsed.events.map((e) => e.name)).toEqual(['valid_event'])

    const disabled = setup({ enabled: false, batchSize: 1 })
    disabled.telemetry.track('page_view')
    disabled.telemetry.track('checkin', { streak: 1 })
    await disabled.telemetry.flush()
    await settle()
    expect(disabled.telemetry.pending()).toEqual([])
    expect(disabled.sent).toHaveLength(0)
    expect(disabled.telemetry.active()).toBe(false)
  })

  it('transport 抛错时事件回到队列，连续失败达到 maxFailures 后停止上报', async () => {
    let attempts = 0
    const { telemetry } = setup({
      batchSize: 2,
      maxFailures: 3,
      transport: async () => {
        attempts += 1
        throw new Error('network down')
      },
    })

    telemetry.track('evt_one')
    telemetry.track('evt_two')
    await settle()
    expect(attempts).toBe(1)
    expect(telemetry.pending().map((e) => e.name)).toEqual(['evt_one', 'evt_two'])
    expect(telemetry.active()).toBe(true)

    await telemetry.flush()
    expect(attempts).toBe(2)
    expect(telemetry.pending().map((e) => e.name)).toEqual(['evt_one', 'evt_two'])
    expect(telemetry.active()).toBe(true)

    await telemetry.flush()
    expect(attempts).toBe(3)
    expect(telemetry.pending()).toEqual([])
    expect(telemetry.active()).toBe(false)

    // 达到失败上限后不再上报，也不再入队
    telemetry.track('evt_three')
    await telemetry.flush()
    await settle()
    expect(attempts).toBe(3)
    expect(telemetry.pending()).toEqual([])
  })

  it('队列超过 maxBuffer 时丢弃最旧的事件', async () => {
    const { telemetry, sent } = setup({ batchSize: 10, maxBuffer: 3 })
    for (let i = 1; i <= 5; i++) telemetry.track(`evt_${i}`)

    expect(telemetry.pending().map((e) => e.name)).toEqual(['evt_3', 'evt_4', 'evt_5'])

    await telemetry.flush()
    expect(sent).toHaveLength(1)
    expect(sent[0].parsed.events.map((e) => e.name)).toEqual(['evt_3', 'evt_4', 'evt_5'])
    expect(telemetry.pending()).toEqual([])
  })
})
