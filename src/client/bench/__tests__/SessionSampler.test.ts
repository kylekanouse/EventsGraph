// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { BenchTarget, FrameSampler, ResultOverlay } from '../BenchmarkRunner'
import { parsePerfSeconds, recordSession, SessionResult, startSessionSampler } from '../SessionSampler'

const createSampler = (): FrameSampler => ({
  start: vi.fn(),
  take: vi.fn(() => [10, 12, 30]),
  dispose: vi.fn(),
})

const createTarget = () => {
  let stopped: (() => void) | undefined
  const target: BenchTarget = {
    applyMessage: vi.fn(),
    onLayoutStopped: (cb) => { stopped = cb },
    drawCalls: () => 7,
    layoutMsPerTick: () => 1.234,
    activityCounts: () => ({ inFlight: 3, rejected: 0 }),
  }
  return { target, stop: () => stopped?.() }
}

const scene = () => ({ context: 'quakes/live', view: 'globe', nodes: 120, links: 80 })

describe('parsePerfSeconds', () => {

  it('reads ?perf as seconds, defaults a bare or bad value to 30, and caps it', () => {
    expect(parsePerfSeconds('')).toBeUndefined()
    expect(parsePerfSeconds('?perf=20')).toBe(20)
    expect(parsePerfSeconds('?perf')).toBe(30)
    expect(parsePerfSeconds('?perf=soon')).toBe(30)
    expect(parsePerfSeconds('?perf=0')).toBe(30)
    expect(parsePerfSeconds('?perf=99999')).toBe(600)
  })
})

describe('recordSession', () => {

  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('samples for the given seconds and reports in the benchmark result format', async () => {
    const { target, stop } = createTarget()
    const sampler = createSampler()

    const run = recordSession(target, scene, 5, sampler)
    await vi.advanceTimersByTimeAsync(2000)
    stop()
    await vi.advanceTimersByTimeAsync(3000)
    const result = await run

    expect(sampler.start).toHaveBeenCalledTimes(1)
    expect(result).toMatchObject({ mode: 'session', params: { seconds: 5 }, context: 'quakes/live', view: 'globe', nodes: 120, links: 80 })
    expect(result.layoutStopMs).toBeGreaterThanOrEqual(2000)
    expect(result.phases.session).toMatchObject({ frames: 3, p50Ms: 12, maxMs: 30, drawCalls: 7, layoutMsPerTick: 1.23, activities: { inFlight: 3, rejected: 0 } })
  })
})

describe('startSessionSampler', () => {

  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('records once, from the first snapshot, and offers the result for download', async () => {
    const { target } = createTarget()
    const sampler = createSampler()
    const overlay: ResultOverlay = { status: vi.fn(), done: vi.fn() }

    const sampling = startSessionSampler(target, scene, 2, overlay, sampler)
    expect(sampler.start).not.toHaveBeenCalled()

    sampling.snapshot()
    sampling.snapshot()
    await vi.advanceTimersByTimeAsync(2000)

    expect(sampler.start).toHaveBeenCalledTimes(1)
    expect(sampler.dispose).toHaveBeenCalledTimes(1)
    const [result, filename] = (overlay.done as ReturnType<typeof vi.fn>).mock.calls[0] as [SessionResult, string]
    expect(result.phases.session.frames).toBe(3)
    expect(filename).toMatch(/^eventsgraph-session-quakes-live-globe-\d+\.json$/)
    expect((window as unknown as { __EVENTSGRAPH_BENCH__?: SessionResult }).__EVENTSGRAPH_BENCH__).toBe(result)
  })
})
