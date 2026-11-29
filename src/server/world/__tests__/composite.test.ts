import fs from 'fs'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Node, Payload, PayloadSchema } from '../../../contract'
import World from '../../../compose/World'
import { buildRegistry } from '../../sources'
import OracleRegistry from '../../sources/OracleRegistry'
import { SourcesConfigSchema } from '../../sources/config'
import { defineOracle } from '../../sources/inprocess/defineOracle'
import QuakeHub from '../../sources/inprocess/quakes/QuakeHub'
import { httpQuakeApis } from '../../sources/inprocess/quakes/apis'
import { EMSC_SIMEULUE, EMSC_VANUATU, USGS_VANUATU } from '../../sources/inprocess/quakes/__tests__/fixtures'
import CompositeOracle from '../CompositeOracle'

const NOW = Date.parse('2026-11-29T01:00:00Z')

const usgsFeature = (id: string, props: Record<string, unknown>, coordinates: [number, number, number]) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates }, properties: { type: 'earthquake', ...props } })

const USGS_FEATURES = [
  USGS_VANUATU,
  usgsFeature('test-ak-1', { mag: 3.1, magType: 'ml', place: 'test place, Alaska', time: Date.parse('2026-11-29T00:10:00Z'), net: 'ak', tsunami: 0 }, [-150.1, 61.2, 35]),
  usgsFeature('test-us-simeulue', { mag: 3.9, magType: 'mb', place: 'test place, Indonesia', time: Date.parse('2026-11-29T00:41:06.5Z'), net: 'us', tsunami: 1, alert: 'yellow' }, [95.47, 2.62, 12]),
]

const fakeFetch = () => async (url: string) => {
  const answer = (body: unknown, status = 200) => ({ ok: status < 400, status, json: async () => body })
  if (url.includes('earthquake.usgs.gov')) { return answer({ features: USGS_FEATURES }) }
  if (url.includes('/eventid/')) { return url.includes('us6000ue7w') ? answer([{ catalog: 'EMSC', eventid: '2096890', misfit: 1.2 }]) : answer({}, 404) }
  if (url.includes('seismicportal.eu/fdsnws')) { return answer({ features: [EMSC_VANUATU, EMSC_SIMEULUE] }) }
  return answer({}, 404)
}

const IN_CODE_PROPS = ['id', 'time', 'updated', 'lat', 'lon', 'depthKm', 'magnitude', 'magnitudeType', 'region', 'place', 'alert', 'tsunami', 'significance', 'status', 'url']

const summary = (world: World) => ({
  entities: world.entities().map((e) => ({ id: e.id, aliases: [...e.aliases].sort(), ...(e.type === 'Quake' ? { props: Object.fromEntries(Object.entries(e.props).filter(([key]) => IN_CODE_PROPS.includes(key)).sort()) } : {}) })).sort((a, b) => a.id.localeCompare(b.id)),
  relations: world.relations().map((r) => `${r.type} ${r.from} ${r.to}`).sort(),
})

const compositeOf = (registry: OracleRegistry): CompositeOracle => (registry as unknown as { _entries: Map<string, { adapter: CompositeOracle }> })._entries.get('composite')?.adapter as CompositeOracle

const worldOf = (composite: CompositeOracle, context: string): World => (composite as unknown as { _running: Map<string, { hub: { _world: World } }> })._running.get(context)?.hub._world as World

const quakesRegistry = () => buildRegistry(SourcesConfigSchema.parse(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../examples/composite/quakes.sources.json'), 'utf8'))), { translated: { fetch: fakeFetch() as never, now: () => Date.now() }, composite: { fetch: fakeFetch() as never, now: () => Date.now() } })

const open = async (registry: OracleRegistry, context: string, session: string = 's1', feed: string = 'f1') => {
  const payloads: Payload[] = []
  const close = await (await registry.prepare({ oracle: 'composite', context, params: {} })).start((payload) => payloads.push(payload), undefined, { session, feed })
  return { payloads, close }
}

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
afterEach(() => { vi.useRealTimers() })

describe('a composite context of configured sources', () => {

  it('merges two agencies\' separately configured sources into the same world the built-in oracle builds', async () => {
    const hub = new QuakeHub({ apis: httpQuakeApis(fakeFetch() as never) })
    const offHub = hub.subscribe(() => {}, 'compare')
    const registry = quakesRegistry()
    const { payloads, close } = await open(registry, 'quakes')
    await vi.advanceTimersByTimeAsync(2000)
    expect(summary(worldOf(compositeOf(registry), 'quakes'))).toEqual(summary((hub as unknown as { _world: World })._world))
    payloads.forEach((payload) => expect(PayloadSchema.safeParse(payload).success).toBe(true))
    const health = payloads.flatMap((p) => p.type === 'delta' ? p.delta.upsertNodes ?? [] : []).filter((n) => n.kind === 'Source').at(-1)
    expect(health).toMatchObject({ id: 'Source:emsc', label: 'EMSC', attrs: { status: 'live' } })
    offHub()
    close()
  })

  it('retracts exactly a disconnected source\'s facts for every viewer, and brings them back on reconnect', async () => {
    const registry = quakesRegistry()
    const { close } = await open(registry, 'quakes')
    await vi.advanceTimersByTimeAsync(2000)
    const before = summary(worldOf(compositeOf(registry), 'quakes'))
    expect(await registry.runControl('composite', 'quakes', 'disconnect', { source: 'emsc' }, { by: 'operator' })).toMatch(/EMSC disconnected/)
    const world = worldOf(compositeOf(registry), 'quakes')
    expect(world.entities().filter((e) => e.sources.includes('emsc'))).toEqual([])
    expect(world.entities('Region')).toEqual([])
    expect(world.entity('Quake:usgs:us6000ue7w')?.aliases).toEqual(['usgs:us6000ue7w'])
    expect(world.entities().map((e) => e.id).sort()).toEqual(['Agency:NEIC', 'Agency:usgs/ak', 'Quake:usgs:test-ak-1', 'Quake:usgs:test-us-simeulue', 'Quake:usgs:us6000ue7w'])
    await registry.runControl('composite', 'quakes', 'reconnect', { source: 'emsc' }, { by: 'operator' })
    await vi.advanceTimersByTimeAsync(2000)
    expect(summary(worldOf(compositeOf(registry), 'quakes'))).toEqual(before)
    close()
  })
})

describe('viewers of a composite context', () => {

  const demo = () => defineOracle({
    id: 'demo', label: 'Demo',
    contexts: [{
      id: 'live', label: 'Live', streamable: true,
      fields: { node: ['owner'] },
      kinds: { node: [{ kind: 'service', label: 'Service' }] },
      actions: [{
        action: { id: 'expand', label: 'Show dependencies', target: 'node', match: { kind: 'service' }, effect: 'read', result: 'delta' },
        run: async (target) => ({ type: 'delta', delta: { upsertNodes: [{ id: 'c', kind: 'service', label: 'C', attrs: { owner: 'team-c' } }], upsertLinks: [{ source: (target as Node).id, target: 'c', kind: 'calls' }] } }),
      }],
      open: (_params, sink) => {
        sink({ type: 'snapshot', graph: { nodes: [{ id: 'a', kind: 'service', label: 'A', attrs: { owner: 'team-a' } }, { id: 'b', kind: 'service', label: 'B' }], links: [{ source: 'a', target: 'b', kind: 'calls' }] } })
        return () => {}
      },
    }],
  })

  const registryWith = (cap?: number) => {
    const registry = new OracleRegistry()
    registry.register(demo())
    const config = SourcesConfigSchema.parse({ composites: [{ id: 'services', label: 'Services', sources: [{ id: 'net', label: 'Network', oracle: 'demo', context: 'live' }], fields: { node: ['owner'] }, ...(cap ? { cap } : {}) }] })
    registry.register(new CompositeOracle(config.composites, {
      context: (oracle, context) => registry.servedContext(oracle, context),
      open: async (request, sink, subscriber) => (await registry.prepare(request)).start(sink, undefined, subscriber),
      action: async (source, request, target, caller) => (await registry.prepareAction({ oracleId: source.oracle, contextId: source.context }, request, target, caller)).run(),
    }, { now: () => Date.now() }))
    return registry
  }

  const nodesOf = (payloads: Payload[]): Map<string, Node> => {
    const nodes = new Map<string, Node>()
    payloads.forEach((p) => {
      if (p.type === 'snapshot') { nodes.clear(); p.graph.nodes.forEach((n) => nodes.set(n.id, n)) }
      if (p.type === 'delta') { p.delta.removeNodes?.forEach((id) => nodes.delete(id)); p.delta.upsertNodes?.forEach((n) => nodes.set(n.id, n)) }
    })
    return nodes
  }

  it('share the world but not their overlays: what one viewer\'s action finds reaches only them', async () => {
    const registry = registryWith()
    const first = await open(registry, 'services', 's1', 'f1')
    const second = await open(registry, 'services', 's2', 'f2')
    await vi.advanceTimersByTimeAsync(500)
    expect([...nodesOf(first.payloads).keys()].sort()).toEqual(['Source:net', 'service:a', 'service:b'])
    const target = nodesOf(first.payloads).get('service:a') as Node
    const result = await (await registry.prepareAction({ oracleId: 'composite', contextId: 'services' }, { feed: 'f1', action: 'net.expand', target: { node: 'service:a' }, params: {} }, target, { session: 's1', by: 'viewer' })).run()
    expect(result).toEqual({ type: 'message', text: '1 entity from Network added to your view only' })
    expect(nodesOf(first.payloads).get('service:c')).toMatchObject({ label: 'C', attrs: { owner: 'team-c' } })
    expect(nodesOf(second.payloads).has('service:c')).toBe(false)
    first.close()
    second.close()
  })

  it('attribute details to the sources that said them', async () => {
    const registry = registryWith()
    const viewer = await open(registry, 'services')
    await vi.advanceTimersByTimeAsync(500)
    const target = nodesOf(viewer.payloads).get('service:a') as Node
    const result = await (await registry.prepareAction({ oracleId: 'composite', contextId: 'services' }, { feed: 'f1', action: 'describe', target: { node: 'service:a' }, params: {} }, target, { session: 's1', by: 'viewer' })).run()
    expect(result.type === 'details' && result.details.sections.map((s) => s.title)).toEqual(['service', 'What Network said'])
    expect(result.type === 'details' && 'fields' in result.details.sections[0] && result.details.sections[0].fields[0]).toEqual({ label: 'Reported by', value: 'Network' })
    viewer.close()
  })

  it('show at most the cap of entities, the longest known first, and say how many each source lost', async () => {
    const registry = registryWith(1)
    const viewer = await open(registry, 'services')
    await vi.advanceTimersByTimeAsync(500)
    const nodes = nodesOf(viewer.payloads)
    expect([...nodes.keys()].filter((id) => id.startsWith('service:'))).toHaveLength(1)
    expect(nodes.get('Source:net')?.attrs?.evicted).toBe(1)
    viewer.close()
  })
})

describe('composite configuration', () => {
  it('refuses a composite inside a composite, a member twice, and a resolver naming no member', () => {
    const base = { id: 'c', label: 'C', sources: [{ id: 'a', oracle: 'demo', context: 'live' }] }
    expect(SourcesConfigSchema.safeParse({ composites: [{ ...base, sources: [{ id: 'a', oracle: 'composite', context: 'x' }] }] }).success).toBe(false)
    expect(SourcesConfigSchema.safeParse({ composites: [{ ...base, sources: [base.sources[0], base.sources[0]] }] }).success).toBe(false)
    expect(SourcesConfigSchema.safeParse({ composites: [{ ...base, resolvers: [{ kind: 'association', type: 'Q', between: ['a', 'b'], properties: { lat: 'lat', lon: 'lon', time: 't' } }] }] }).success).toBe(false)
    expect(SourcesConfigSchema.safeParse({ composites: [base] }).success).toBe(true)
  })
})
