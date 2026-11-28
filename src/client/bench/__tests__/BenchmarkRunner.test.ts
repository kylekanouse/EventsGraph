// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { runBenchmark, BenchTarget, FrameSampler } from '../BenchmarkRunner'
import { BenchParams } from '../fixtures'
import IGraphData from '../../../server/domain/IGraphData'
import IEventData from '../../../server/domain/IEventData'

const params = (overrides: Partial<BenchParams> = {}): BenchParams => ({
  kind: 'scalefree', nodes: 200, seed: 1, rate: 50, seconds: 1, delta: 10, renderer: 'legacy', ...overrides,
})

const createSampler = (): FrameSampler => ({
  start: vi.fn(),
  take: vi.fn(() => [16, 16, 17]),
  dispose: vi.fn(),
})

const createTarget = (stopsLayout: boolean = true) => {
  let stopped: (() => void) | undefined
  const loaded: IGraphData[] = []
  const updates: IGraphData[] = []
  const events: IEventData[] = []

  const target: BenchTarget = {
    loadGraphData: (data) => { loaded.push(data); if (stopsLayout) { setTimeout(() => stopped?.(), 500) } },
    updateGraphData: (data) => { updates.push(data); if (stopsLayout) { setTimeout(() => stopped?.(), 300) } },
    sendEventFromData: (data) => { events.push(data) },
    onLayoutStopped: (cb) => { stopped = cb },
    drawCalls: () => 42,
  }

  return { target, loaded, updates, events }
}

describe('runBenchmark', () => {

  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('runs every phase and reports frames, draw calls and counts', async () => {
    const { target, loaded, updates, events } = createTarget()
    const sampler = createSampler()

    const run = runBenchmark(target, params(), sampler)
    await vi.runAllTimersAsync()
    const result = await run

    expect(loaded).toHaveLength(1)
    expect(loaded[0].nodes).toHaveLength(200)
    expect(result.nodes).toBe(200)
    expect(updates).toHaveLength(1)
    expect(updates[0].nodes).toHaveLength(10)
    expect(events.length).toBeGreaterThanOrEqual(40)
    expect(events.length).toBeLessThanOrEqual(50)
    expect(Object.keys(result.phases)).toEqual(['layout', 'settled', 'activity', 'delta'])
    expect(result.phases.layout?.frames).toBe(3)
    expect(result.phases.layout?.drawCalls).toBe(42)
    expect(result.timedOut).toEqual([])
    expect(sampler.start).toHaveBeenCalledTimes(1)
  })

  it('skips the activity and delta phases when their parameters are zero', async () => {
    const { target, updates, events } = createTarget()

    const run = runBenchmark(target, params({ rate: 0, delta: 0 }), createSampler())
    await vi.runAllTimersAsync()
    const result = await run

    expect(Object.keys(result.phases)).toEqual(['layout', 'settled'])
    expect(updates).toHaveLength(0)
    expect(events).toHaveLength(0)
  })

  it('records a timeout when the layout never reports that it stopped', async () => {
    const { target } = createTarget(false)

    const run = runBenchmark(target, params({ rate: 0 }), createSampler())
    await vi.runAllTimersAsync()
    const result = await run

    expect(result.timedOut).toEqual(['layout', 'delta'])
  })
})
