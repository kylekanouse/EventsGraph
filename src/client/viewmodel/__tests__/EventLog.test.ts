import { describe, it, expect } from 'vitest'
import EventLog, { LOG_SIZE, entryRef } from '../EventLog'
import { Scheduler } from '../store'
import { compactEvents } from '../sceneCommands'
import { refKey } from '../refs'

const clock = () => {
  let now = 1_000_000
  const scheduler: Scheduler = { now: () => now, setTimeout: () => 0, clearTimeout: () => {} }
  return { scheduler, advance: (ms: number) => { now += ms } }
}

const request = (n: number, magnitude?: number) => ({ id: 'r' + n, at: '2026-11-28T00:00:00Z', kind: 'request', source: 'gw', target: 'svc', magnitude })

describe('EventLog', () => {

  it('keeps the last LOG_SIZE entries but counts every activity per entity', () => {
    const { scheduler } = clock()
    const log = new EventLog({ scheduler })
    for (let i = 0; i < LOG_SIZE + 20; i++) { log.activity(request(i, 0.5)) }
    log.activity({ id: 'e', at: '2026-11-28T00:00:00Z', kind: 'Error', outcome: 'error', node: 'svc' })
    log.tick()
    const state = (log as unknown as { _snapshot(): ReturnType<typeof log.store.get> })._snapshot()
    expect(state.entries).toHaveLength(LOG_SIZE)
    expect(state.total).toBe(LOG_SIZE + 21)
    expect(state.errors60s).toBe(1)
    expect(log.entity('node:svc')).toEqual({ counts: { request: LOG_SIZE + 20, Error: 1 }, errors60s: 1, means: { request: 0.5 }, fieldMeans: {} })
    expect(log.entity('link:gw→svc').counts).toEqual({ request: LOG_SIZE + 20 })
    expect(log.errors60s('node:svc')).toBe(1)
    expect(log.errors60s('node:nobody')).toBe(0)
    expect(log.recent('node:svc', 2).map((e) => e.n)).toEqual([LOG_SIZE + 21, LOG_SIZE + 20])
  })

  it('answers queries newest first, by entity, kind, type, errors and age, counting what matched', () => {
    const { scheduler, advance } = clock()
    const log = new EventLog({ scheduler })
    log.added('svc', 'Service')
    log.activity(request(1, 2))
    advance(60_000)
    log.activity({ id: 'e', at: '2026-11-28T00:00:00Z', kind: 'Error', outcome: 'error', node: 'svc' })
    log.changed('gw', [{ key: 'status', from: 'ok', to: 'down' }])
    log.activity(request(2))

    const all = log.query({ limit: 2 })
    expect(all).toMatchObject({ matched: 5, held: 5, byKind: { request: 2, Error: 1 }, kinds: { request: 2, Error: 1 }, oldestAt: 1_000_000 })
    expect(all.rows.map((e) => e.n)).toEqual([5, 4])
    expect(log.query({ key: 'node:svc', limit: 10 }).rows.map((e) => e.type)).toEqual(['activity', 'activity', 'activity', 'added'])
    expect(log.query({ key: 'link:gw→svc', limit: 10 }).matched).toBe(2)
    expect(log.query({ kind: 'request', seconds: 30, limit: 10 }).rows.map((e) => e.n)).toEqual([5])
    expect(log.query({ errors: true, limit: 10 }).rows.map((e) => e.n)).toEqual([3])
    expect(log.query({ type: 'changed', limit: 10 }).rows.map((e) => e.n)).toEqual([4])
    expect(log.query({ kind: 'nothing', limit: 10 })).toMatchObject({ matched: 0, rows: [], kinds: { request: 2, Error: 1 } })
  })

  it('keeps the text a read answered, on its entity or the scene, within the same LOG_SIZE entries', () => {
    const { scheduler } = clock()
    const log = new EventLog({ scheduler })
    log.message({ intent: 'nearby', label: 'Quakes nearby', target: { node: 'q1' }, text: '3 found', by: 'viewer' })
    log.message({ intent: 'speed', label: 'Speed', text: 'Speed set to 5', by: 'assistant' })
    log.message({ intent: 'trace', label: 'Trace', target: { link: { source: 'gw', target: 'svc' } }, text: 'ok', by: 'lesson' })
    expect(log.query({ type: 'message', limit: 10 }).rows.map((e) => e.n)).toEqual([3, 2, 1])
    expect(log.recent('node:q1').map((e) => e.n)).toEqual([1])
    expect(log.query({ key: 'link:gw→svc', limit: 10 }).rows.map((e) => e.n)).toEqual([3])
    expect(log.query({ kind: 'nearby', limit: 10 }).matched).toBe(0)
    const rows = log.query({ limit: 10 }).rows
    expect(rows.map(entryRef)).toEqual([{ link: { source: 'gw', target: 'svc' } }, undefined, { node: 'q1' }])
    expect(compactEvents(log.query({ limit: 10 }), undefined, scheduler.now(), (ref) => refKey(ref)).entries).toMatchObject([
      { type: 'message', read: 'trace', entity: 'link:gw→svc', text: 'ok', by: 'lesson' },
      { type: 'message', read: 'speed', text: 'Speed set to 5', by: 'assistant' },
      { type: 'message', read: 'nearby', entity: 'node:q1', text: '3 found', by: 'viewer' },
    ])
    for (let i = 0; i < LOG_SIZE; i++) { log.activity(request(i)) }
    expect(log.query({ type: 'message', limit: 10 }).matched).toBe(0)
  })

  it('keeps only what an occurrence type retains: the newest of its count, none past its age', () => {
    const { scheduler, advance } = clock()
    const log = new EventLog({ scheduler })
    log.setRetention({ version: '1.0.0', occurrences: [{ type: 'request', retain: { count: 5, ageSec: 30 } }] })
    for (let i = 0; i < 12; i++) { log.activity(request(i)) }
    log.activity({ id: 'e', at: '2026-11-28T00:00:00Z', kind: 'Error', outcome: 'error', node: 'svc' })
    const entries = () => (log as unknown as { _snapshot(): ReturnType<typeof log.store.get> })._snapshot().entries
    expect(entries().map((e) => e.type === 'activity' ? e.activity.id : '')).toEqual(['r7', 'r8', 'r9', 'r10', 'r11', 'e'])
    advance(31_000)
    log.tick()
    expect(entries().map((e) => e.type === 'activity' ? e.activity.id : '')).toEqual(['e'])
    expect(log.entity('node:svc').counts).toEqual({ request: 12, Error: 1 })
  })

  it('forgets counts older than a minute and computes the rate over recent seconds', () => {
    const { scheduler, advance } = clock()
    const log = new EventLog({ scheduler })
    for (let i = 0; i < 10; i++) { log.activity(request(i)) }
    const snap = () => (log as unknown as { _snapshot(): ReturnType<typeof log.store.get> })._snapshot()
    expect(snap().rate).toBe(2)
    advance(61_000)
    expect(snap().rate).toBe(0)
    expect(log.entity('node:svc').counts).toEqual({})
  })

  it('holds the visible entries while paused and counts what arrived meanwhile', () => {
    const { scheduler } = clock()
    const log = new EventLog({ scheduler })
    log.activity(request(1))
    log.pause(true)
    log.activity(request(2))
    log.changed('svc', [{ key: 'status', from: 'ok', to: 'down' }], 'Service')
    expect(log.store.get()).toMatchObject({ paused: true, unseen: 0 })
    log.pause(false)
    log.pause(true)
    log.activity(request(3))
    log.pause(false)
    expect(log.store.get().entries.map((e) => e.type)).toEqual(['activity', 'activity', 'changed', 'activity'])
  })

  it("drops an entity's stats when its node is removed", () => {
    const { scheduler } = clock()
    const log = new EventLog({ scheduler })
    log.activity(request(1))
    log.removed('svc', 'Service')
    expect(log.entity('node:svc').counts).toEqual({})
    expect(log.entity('link:gw→svc').counts).toEqual({})
    expect(log.entity('node:gw').counts).toEqual({ request: 1 })
  })

  it('places backlog activities at their own time, averages numeric attrs, and keeps source times', () => {
    const { scheduler } = clock()
    const log = new EventLog({ scheduler })
    const at = (msAgo: number) => new Date(1_000_000 - msAgo).toISOString()
    log.activity({ id: 'old', at: at(120_000), kind: 'request', node: 'svc', attrs: { latencyMs: 999 } }, 1_000_000 - 120_000)
    log.activity({ id: 'a', at: at(2000), kind: 'request', node: 'svc', attrs: { latencyMs: 100 } }, 1_000_000 - 2000)
    log.activity({ id: 'b', at: at(0), kind: 'request', node: 'svc', attrs: { latencyMs: 200, note: 'x' } })
    expect(log.entity('node:svc')).toMatchObject({ counts: { request: 2 }, fieldMeans: { latencyMs: 150 } })
    expect(log.recent('node:svc').map((e) => e.at)).toEqual([1_000_000, 998_000, 880_000])
    log.touch(['svc'], '2026-11-28T00:00:00Z')
    expect(log.updatedAt('svc')).toEqual({ at: Date.parse('2026-11-28T00:00:00Z'), basis: 'source' })
    log.touch(['svc'])
    expect(log.updatedAt('svc')).toEqual({ at: 1_000_000, basis: 'received' })
  })
})
