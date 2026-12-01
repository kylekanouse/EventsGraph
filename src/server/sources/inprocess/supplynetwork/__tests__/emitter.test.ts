import { describe, expect, it } from 'vitest'
import { Payload, PayloadSchema, fieldKeys, linkKey, validateDelta, validateSnapshot } from '../../../../../contract'
import { DomainEvent, Scale } from '../domain/model'
import { fork } from '../domain/random'
import { advance } from '../domain/simulation'
import { SCENARIOS, Storyline, applyStep, dueSteps } from '../domain/scenarios'
import { Projection } from '../adapter/project'
import { Emitter, MAX_DEFERRED, ROUTINE_KINDS, TICK_MS } from '../adapter/emitter'
import { BUDGETS, SIM_MS_PER_WALL_MS } from '../SupplyHub'
import { fields } from '../manifest'
import { world } from './worlds'

const drive = (scale: Scale, story: Storyline, ticks: number) => {
  const w = world(scale)
  const projection = new Projection(w, story.label)
  const emitter = new Emitter(w, projection, { budgetPerSecond: BUDGETS[scale], random: fork(1, 'draws') })
  const snapshot = projection.snapshot()
  const perTick: Payload[][] = []
  for (let i = 1; i <= ticks; i++) {
    const before = w.simMs
    const events = advance(w, TICK_MS * SIM_MS_PER_WALL_MS)
    dueSteps(story, before, w.simMs).forEach((step) => events.push(...applyStep(w, step).events))
    perTick.push(emitter.take(events, i * TICK_MS).payloads)
  }
  return { w, projection, emitter, snapshot, perTick }
}

// A full port-closure loop at small scale: about two and a half minutes of wall time.
const closure = drive('small', SCENARIOS['port-closure'], Math.ceil((SCENARIOS['port-closure'].loopHours as number) * 3_600_000 / SIM_MS_PER_WALL_MS / TICK_MS))

describe('the emitter', () => {

  it('stays within the budget in every tick and every rolling second', () => {
    const budget = BUDGETS.small, perTick = budget * TICK_MS / 1000
    closure.perTick.forEach((payloads) => expect(payloads.length).toBeLessThanOrEqual(perTick))
    const window = 1000 / TICK_MS
    for (let i = 0; i + window <= closure.perTick.length; i++) {
      expect(closure.perTick.slice(i, i + window).reduce((sum, payloads) => sum + payloads.length, 0)).toBeLessThanOrEqual(budget)
    }
  })

  it('sends at most one delta a second, unless the structure changed', () => {
    const deltaTicks = closure.perTick.flatMap((payloads, i) => payloads.some((p) => p.type === 'delta') ? [i] : [])
    const close = deltaTicks.filter((tick, k) => k > 0 && tick - deltaTicks[k - 1] < 1000 / TICK_MS)
    close.forEach((tick) => {
      const delta = closure.perTick[tick].find((p) => p.type === 'delta')
      expect(delta?.type === 'delta' && (delta.delta.upsertLinks?.length || delta.delta.removeLinks?.length)).toBeTruthy()
    })
  })

  it('fills the rest of each tick with routine flow, mostly replenishments', () => {
    const activities = closure.perTick.flat().flatMap((p) => p.type === 'activity' ? [p.activity] : [])
    const routine = activities.filter((a) => ROUTINE_KINDS.includes(a.kind))
    expect(routine.length / closure.perTick.length).toBeGreaterThan(BUDGETS.small * TICK_MS / 1000 * 0.8)
    expect(routine.filter((a) => a.kind === 'Replenishment').length / routine.length).toBeGreaterThan(0.4)
    expect(activities.some((a) => a.kind === 'HubClosed') && activities.some((a) => a.kind === 'HubReopened')).toBe(true)
    expect(activities.some((a) => a.kind === 'StockOut')).toBe(true)
    expect(activities.some((a) => a.kind === 'Expedite')).toBe(true)
  })

  it('defers exceptions past the budget without dropping them, and drops the oldest delay only past the queue limit', () => {
    const w = world('small')
    const projection = new Projection(w, 'x')
    const emitter = new Emitter(w, projection, { budgetPerSecond: 60, random: fork(1, 'draws') })
    const stores = w.byKind.Store.slice(0, 100)
    let sent = 0
    sent += emitter.take(stores.map((s): DomainEvent => ({ type: 'StockedOut', site: s.id })), 0).payloads.filter((p) => p.type === 'activity' && p.activity.kind === 'StockOut').length
    for (let i = 1; i < 30; i++) { sent += emitter.take([], i * TICK_MS).payloads.filter((p) => p.type === 'activity' && p.activity.kind === 'StockOut').length }
    expect(sent).toBe(100)
    expect(emitter.dropped).toBe(0)

    const lane = [...w.lanes.values()].find((l) => l.kind === 'serves')?.id as string
    emitter.take(Array.from({ length: MAX_DEFERRED + 50 }, (): DomainEvent => ({ type: 'LaneDelayed', lane, hours: 5 })), 10_000)
    expect(emitter.dropped).toBe(50)
    expect(emitter.deferred).toBeLessThanOrEqual(MAX_DEFERRED)
  })
})

describe('the projection', () => {

  it('sends only valid payloads, with declared attrs, that a feed\'s graph never rejects', () => {
    expect(validateSnapshot(closure.snapshot)).toBeUndefined()
    const declared = { node: new Set(fieldKeys(fields.node)), link: new Set(fieldKeys(fields.link)), activity: new Set(fieldKeys(fields.activity)) }
    const nodes = new Set(closure.snapshot.nodes.map((n) => n.id)), links = new Set(closure.snapshot.links.map((l) => linkKey(l.source, l.target)))
    closure.snapshot.nodes.forEach((n) => Object.keys(n.attrs ?? {}).forEach((key) => expect(declared.node.has(key), key).toBe(true)))
    closure.snapshot.links.forEach((l) => Object.keys(l.attrs ?? {}).forEach((key) => expect(declared.link.has(key), key).toBe(true)))
    expect(PayloadSchema.safeParse({ type: 'snapshot', graph: closure.snapshot }).success).toBe(true)
    let deltas = 0, activities = 0
    closure.perTick.flat().forEach((payload) => {
      expect(PayloadSchema.safeParse(payload).success).toBe(true)
      if (payload.type === 'delta') {
        deltas++
        expect(validateDelta(payload.delta, (id) => nodes.has(id))).toBeUndefined()
        payload.delta.removeLinks?.forEach((l) => links.delete(linkKey(l.source, l.target)))
        payload.delta.upsertNodes?.forEach((n) => {
          nodes.add(n.id)
          Object.keys(n.attrs ?? {}).forEach((key) => expect(declared.node.has(key), key).toBe(true))
        })
        payload.delta.upsertLinks?.forEach((l) => links.add(linkKey(l.source, l.target)))
      }
      if (payload.type === 'activity') {
        activities++
        const a = payload.activity
        expect(a.node ? nodes.has(a.node) : links.has(linkKey(a.source as string, a.target as string)), JSON.stringify(a)).toBe(true)
        Object.keys(a.attrs ?? {}).forEach((key) => expect(declared.activity.has(key), key).toBe(true))
      }
    })
    expect(deltas).toBeGreaterThan(100)
    expect(activities).toBeGreaterThan(8000)
  })

  it('holds back figures that move by little, so a steady world sends small deltas', () => {
    const steady = drive('small', SCENARIOS.steady, 600)
    const upserts = steady.perTick.flat().flatMap((p) => p.type === 'delta' ? [p.delta.upsertNodes?.length ?? 0] : [])
    expect(upserts.length).toBeGreaterThan(0)
    expect(upserts.slice(5).every((n) => n < 50)).toBe(true)
  })
})
