import { describe, it, expect } from 'vitest'
import { CONTRACT_VERSION, Message } from '../../../contract'
import FeedStatus from '../FeedStatus'
import { Scheduler } from '../store'

// Timers run only when the test says so.
const manualScheduler = () => {
  let now = 0
  const timers: Array<{ at: number, cb: () => void, id: number }> = []
  let ids = 0
  const scheduler: Scheduler = {
    now: () => now,
    setTimeout: (cb, ms) => { const id = ++ids; timers.push({ at: now + ms, cb, id }); return id },
    clearTimeout: (id) => { const i = timers.findIndex((t) => t.id === id); if (i >= 0) { timers.splice(i, 1) } },
  }
  const advance = (ms: number): void => {
    now += ms
    timers.filter((t) => t.at <= now).forEach((t) => { timers.splice(timers.indexOf(t), 1); t.cb() })
  }
  return { scheduler, advance }
}

const env = { contractVersion: CONTRACT_VERSION, feed: 'f', seq: 1 }
const request = { oracle: 'o', context: 'c', params: {} }
const title = { oracle: 'Oracle', context: 'Context' }

describe('FeedStatus', () => {

  it('goes opening → live for a streamable feed, and fails with a retry toast when the feed fails', () => {
    const status = new FeedStatus(manualScheduler().scheduler)
    status.opening(request, title, true)
    expect(status.store.get().phase).toBe('opening')
    status.message({ ...env, type: 'snapshot', graph: { nodes: [], links: [] } })
    expect(status.store.get().phase).toBe('live')
    status.ended({ feed: 'f', status: 'failed', reason: 'source-unavailable' })
    expect(status.store.get()).toMatchObject({ phase: 'failed', reason: 'source-unavailable' })
    expect(status.store.get().toasts).toEqual([{ id: 1, severity: 'error', text: 'The feed failed: source-unavailable', retry: true }])
    status.dismiss(1)
    expect(status.store.get().toasts).toEqual([])
  })

  it('shows loading with progress, then loaded, for a one-shot feed', () => {
    const { scheduler, advance } = manualScheduler()
    const status = new FeedStatus(scheduler)
    status.opening(request, title, false)
    status.message({ ...env, type: 'progress', progress: 0.25 })
    expect(status.store.get()).toMatchObject({ phase: 'loading', progress: 0.25 })
    status.message({ ...env, type: 'progress', progress: 0.5 })
    expect(status.store.get().progress).toBe(0.25)
    advance(250)
    expect(status.store.get().progress).toBe(0.5)
    status.message({ ...env, type: 'snapshot', graph: { nodes: [], links: [] } })
    status.message({ ...env, type: 'complete' } as Message)
    expect(status.store.get()).toMatchObject({ phase: 'loaded', progress: undefined })
  })

  it('counts warnings from server health and its own refusals, publishing within a quarter second', () => {
    const { scheduler, advance } = manualScheduler()
    const status = new FeedStatus(scheduler)
    status.opening(request, title, true)
    status.health({ feed: 'f', received: 10, applied: 8, invalid: 2, rateLimited: 1, rejected: 2 })
    status.invalid()
    status.rejected({ feed: 'f', type: 'delta', reason: 'unknown node' })
    expect(status.store.get().warnings).toBe(0)
    advance(250)
    expect(status.store.get().warnings).toBe(7)
  })

  it('reports an open the server refused, and keeps toasts across a new open', () => {
    const status = new FeedStatus(manualScheduler().scheduler)
    status.opening(request, title, true)
    status.opened({ ok: false, reason: 'Unable to find oracle o' })
    expect(status.store.get().phase).toBe('failed')
    status.opening(request, title, true)
    expect(status.store.get().toasts[0].text).toBe('Could not open Oracle › Context: Unable to find oracle o')
  })
})
