import { describe, expect, it } from 'vitest'
import { Payload } from '../../../../../contract'
import { BACKLOG, SupplyDeps, SupplyHubs, WorldKey } from '../SupplyHub'
import { PLACES } from './worlds'

const clock = () => {
  let now = 0, next = 0
  const timers = new Map<number, () => void>()
  const deps: SupplyDeps = {
    now: () => now,
    setInterval: (run) => { timers.set(++next, run); return next },
    clearInterval: (handle) => { timers.delete(handle as number) },
    places: PLACES,
  }
  const pass = (ms: number): void => {
    for (let t = 0; t < ms; t += 100) {
      now += 100
      timers.forEach((run) => run())
    }
  }
  return { deps, timers, pass }
}

const KEY: WorldKey = { scale: 'small', scenario: 'port-closure', seed: 1 }

const collect = (): { payloads: Payload[], sink: (p: unknown) => void } => {
  const payloads: Payload[] = []
  return { payloads, sink: (p) => payloads.push(p as Payload) }
}

describe('SupplyHubs', () => {

  it('shares one world between viewers of the same key, and starts another for another key', () => {
    const { deps, timers, pass } = clock()
    const hubs = new SupplyHubs(deps)
    const a = collect(), b = collect(), c = collect()
    hubs.subscribe(KEY, a.sink, { session: 's1', feed: 'f1' })
    hubs.subscribe(KEY, b.sink, { session: 's2', feed: 'f1' })
    hubs.subscribe({ ...KEY, seed: 2 }, c.sink)
    expect(timers.size).toBe(2)
    expect(hubs.running()).toHaveLength(2)
    pass(5000)
    expect(a.payloads[0].type).toBe('snapshot')
    expect(a.payloads.slice(1)).toEqual(b.payloads.slice(1))
    expect(hubs.forFeed({ session: 's1', feed: 'f1' })).toBe(hubs.forFeed({ session: 's2', feed: 'f1' }))
    expect(hubs.forFeed({ session: 's3', feed: 'f1' })).toBeUndefined()
  })

  it('gives a late joiner the current graph and at most the last 500 exceptions, then the same payloads', () => {
    const { deps, pass } = clock()
    const hubs = new SupplyHubs(deps)
    const first = collect(), late = collect()
    hubs.subscribe(KEY, first.sink)
    pass(90_000)
    hubs.subscribe(KEY, late.sink)
    const snapshot = late.payloads[0]
    expect(snapshot.type).toBe('snapshot')
    if (snapshot.type !== 'snapshot') { return }
    expect(snapshot.activities?.length).toBeGreaterThan(0)
    expect(snapshot.activities?.length).toBeLessThanOrEqual(BACKLOG)
    expect(snapshot.activities?.every((a) => !['Delivery', 'Shipment', 'Replenishment'].includes(a.kind))).toBe(true)
    expect(snapshot.graph.nodes.some((n) => n.id === 'Scenario:clock' && n.attrs?.phase !== 'Steady state')).toBe(true)
    const before = first.payloads.length
    pass(1000)
    expect(late.payloads.slice(1)).toEqual(first.payloads.slice(before))
  })

  it('stops the world when the last viewer leaves, and rebuilds the same one on reopening', () => {
    const { deps, timers, pass } = clock()
    const hubs = new SupplyHubs(deps)
    const a = collect(), b = collect()
    const closeA = hubs.subscribe(KEY, a.sink, { session: 's', feed: 'f' })
    const closeB = hubs.subscribe(KEY, b.sink)
    pass(2000)
    closeA()
    expect(timers.size).toBe(1)
    expect(hubs.forFeed({ session: 's', feed: 'f' })).toBeUndefined()
    closeB()
    closeB()
    expect(timers.size).toBe(0)
    expect(hubs.running()).toEqual([])
    const again = collect()
    hubs.subscribe(KEY, again.sink)
    const graph = (p: Payload) => p.type === 'snapshot' ? p.graph : undefined
    expect(graph(again.payloads[0])).toEqual(graph(a.payloads[0]))
  })

  it('applies a control to every running world, and says so', () => {
    const { deps, pass } = clock()
    const hubs = new SupplyHubs(deps)
    expect(hubs.control({ at: 0, do: 'closeHub', hub: 'rotterdam' })).toMatch(/^No demo world is running/)
    const a = collect(), b = collect()
    hubs.subscribe({ ...KEY, scenario: 'steady' }, a.sink)
    hubs.subscribe({ ...KEY, scenario: 'steady', seed: 9 }, b.sink)
    expect(hubs.control({ at: 0, do: 'closeHub', hub: 'rotterdam' })).toBe('Closed Rotterdam in 2 of 2 running worlds.')
    expect(hubs.control({ at: 0, do: 'closeHub', hub: 'rotterdam' })).toMatch(/^Nothing changed/)
    pass(200)
    ;[a, b].forEach(({ payloads }) => {
      expect(payloads.some((p) => p.type === 'activity' && p.activity.kind === 'HubClosed' && p.activity.node === 'Hub:rotterdam')).toBe(true)
      expect(payloads.some((p) => p.type === 'delta' && p.delta.upsertNodes?.some((n) => n.id === 'Hub:rotterdam' && n.attrs?.status === 'closed'))).toBe(true)
    })
  })
})
