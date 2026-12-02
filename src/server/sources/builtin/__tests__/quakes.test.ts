import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Activity, Node, Payload, PayloadSchema } from '../../../../contract'
import World from '../../../../compose/World'
import { logger } from '../../../platform/logger'
import { buildRegistry } from '../..'
import OracleRegistry from '../../OracleRegistry'
import { FROZEN, fakeFetch, summaryOf } from './fixtures'

const NOW = Date.parse('2026-11-29T01:00:00Z')

type Held = { payloads: Payload[], close: () => void }

const registryWith = (calls: string[] = [], options: { failEmscNearby?: boolean } = {}) =>
  buildRegistry(undefined, { translated: { fetch: fakeFetch(calls, options) as never, now: () => Date.now() } })

const open = async (registry: OracleRegistry, session: string, feed: string): Promise<Held> => {
  const payloads: Payload[] = []
  const close = await (await registry.prepare({ oracle: 'quakes', context: 'live', params: {} })).start((payload) => payloads.push(payload), undefined, { session, feed })
  return { payloads, close }
}

const nodesOf = (payloads: Payload[]): Map<string, Node> => {
  const nodes = new Map<string, Node>()
  payloads.forEach((p) => {
    if (p.type === 'snapshot') { nodes.clear(); p.graph.nodes.forEach((n) => nodes.set(n.id, n)) }
    if (p.type === 'delta') { p.delta.removeNodes?.forEach((id) => nodes.delete(id)); p.delta.upsertNodes?.forEach((n) => nodes.set(n.id, n)) }
  })
  return nodes
}

const activitiesOf = (payloads: Payload[]): Activity[] => payloads.flatMap((p) => p.type === 'activity' ? [p.activity] : [])

const worldOf = (registry: OracleRegistry): World => (registry as unknown as { _entries: Map<string, { adapter: { _hub: { _world: World } } }> })._entries.get('quakes')?.adapter._hub._world as World

const run = async (registry: OracleRegistry, held: Held, session: string, feed: string, action: string, node: string, params: Record<string, unknown> = {}) =>
  (await registry.prepareAction({ oracleId: 'quakes', contextId: 'live' }, { feed, intent: action, target: { node }, params }, nodesOf(held.payloads).get(node), { session, by: 'viewer' })).run()

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

describe('the built-in earthquake world, from configuration', () => {

  it('builds the world the retired in-code oracle built, with regions at their quakes and the same labels', async () => {
    const registry = registryWith()
    const viewer = await open(registry, 's1', 'f1')
    await vi.advanceTimersByTimeAsync(2000)
    expect(summaryOf(worldOf(registry))).toEqual({ entities: FROZEN.entities, relations: FROZEN.relations })
    const nodes = nodesOf(viewer.payloads)
    expect([...nodes.values()].filter((n) => n.kind === 'Region').map((n) => ({ id: n.id, label: n.label, lat: n.attrs?.lat, lon: n.attrs?.lon, quakes: n.attrs?.quakes })).sort((a, b) => a.id.localeCompare(b.id))).toEqual(FROZEN.regions)
    expect([...nodes.values()].filter((n) => n.kind === 'Quake').map((n) => ({ id: n.id, label: n.label, lens: n.attrs?.lens })).sort((a, b) => a.id.localeCompare(b.id))).toEqual(FROZEN.labels)
    expect(nodes.get('Source:emsc')).toMatchObject({ kind: 'Source', label: 'EMSC', attrs: { status: 'live', received: 1 } })
    viewer.payloads.forEach((payload) => expect(PayloadSchema.safeParse(payload).success).toBe(true))
    viewer.close()
  })

  it('runs Nearby on both agencies and adds what they find to the asking viewer\'s scene only, marked pending then completed', async () => {
    const calls: string[] = []
    const registry = registryWith(calls)
    const first = await open(registry, 's1', 'f1'), second = await open(registry, 's2', 'f2')
    await vi.advanceTimersByTimeAsync(2000)
    const audit = vi.spyOn(logger, 'info')
    const answer = await run(registry, first, 's1', 'f1', 'nearby', 'Quake:usgs:us6000ue7w', { radiusKm: 300 })
    await vi.advanceTimersByTimeAsync(10)
    expect(answer).toEqual({ type: 'message', text: 'USGS 1, EMSC 0; 1 new' })
    expect(calls.some((url) => url.includes('latitude=-13.8795') && url.includes('maxradiuskm=300'))).toBe(true)
    expect(calls.some((url) => url.includes('lat=-13.8795') && url.includes('maxradius=2.698'))).toBe(true)
    expect(nodesOf(first.payloads).has('Quake:usgs:test-ak-2')).toBe(true)
    expect(nodesOf(second.payloads).has('Quake:usgs:test-ak-2')).toBe(false)
    expect(activitiesOf(first.payloads).filter((a) => a.kind.startsWith('Nearby')).map((a) => [a.kind, a.node])).toEqual([['NearbyRequested', 'Quake:usgs:us6000ue7w'], ['NearbyCompleted', 'Quake:usgs:us6000ue7w']])
    expect(activitiesOf(second.payloads).some((a) => a.kind.startsWith('Nearby'))).toBe(false)
    const steps = audit.mock.calls.flatMap(([fields]) => (fields as { audit?: string, step?: string, source?: string }).audit === 'intent' ? [`${(fields as { step: string }).step}${(fields as { source?: string }).source ? ` ${(fields as { source: string }).source}` : ''}`] : [])
    expect(steps).toEqual(['requested', 'source usgs', 'source emsc', 'completed'])
    first.close()
    second.close()
  })

  it('names an agency that failed rather than hiding it, and marks the run partial', async () => {
    const registry = registryWith([], { failEmscNearby: true })
    const viewer = await open(registry, 's1', 'f1')
    await vi.advanceTimersByTimeAsync(2000)
    const answer = await run(registry, viewer, 's1', 'f1', 'nearby', 'Quake:usgs:us6000ue7w', { radiusKm: 300 })
    expect(answer.type === 'message' && answer.text).toMatch(/^USGS 1, EMSC failed \(www\.seismicportal\.eu answered 503\); 1 new/)
    expect(activitiesOf(viewer.payloads).filter((a) => a.kind.startsWith('Nearby')).map((a) => a.kind)).toEqual(['NearbyRequested', 'NearbyPartial'])
    viewer.close()
  })

  it('answers Details with what each agency said and how their reports were matched', async () => {
    const registry = registryWith()
    const viewer = await open(registry, 's1', 'f1')
    await vi.advanceTimersByTimeAsync(2000)
    const answer = await run(registry, viewer, 's1', 'f1', 'describe', 'Quake:usgs:us6000ue7w')
    expect(answer.type === 'details' && answer.details.sections.map((s) => s.title)).toEqual(['Quake', 'What USGS said', 'What EMSC said', 'How the reports were matched'])
    viewer.close()
  })

  it('lets the operator disconnect an agency, retracting exactly its reports, and offers links out per agency', async () => {
    const registry = registryWith()
    const viewer = await open(registry, 's1', 'f1')
    await vi.advanceTimersByTimeAsync(2000)
    const context = registry.listManifests().find((m) => m.oracle.id === 'quakes')?.contexts[0]
    expect(context?.intents?.map((i) => i.intent)).toEqual(['describe', 'nearby', 'openUsgs', 'openEmsc'])
    expect(nodesOf(viewer.payloads).get('Quake:usgs:us6000ue7w')?.attrs).toMatchObject({ usgsId: 'us6000ue7w', emscId: '20261128_0000382', inUsgs: true, inEmsc: true, sources: 'USGS + EMSC' })
    expect(await registry.runControl('quakes', 'live', 'disconnect', { input: 'emsc' }, { by: 'operator' })).toBe('EMSC disconnected; its reports are retracted')
    expect(worldOf(registry).entities().filter((e) => e.sources.includes('emsc'))).toEqual([])
    expect(nodesOf(viewer.payloads).get('Source:emsc')?.attrs?.status).toBe('disconnected')
    viewer.close()
  })
})
