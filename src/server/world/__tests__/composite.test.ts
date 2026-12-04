import fs from 'fs'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Node, Payload, PayloadSchema } from '../../../contract'
import World from '../../../compose/World'
import { buildRegistry, portOf } from '../../sources'
import OracleRegistry from '../../sources/OracleRegistry'
import { DEFAULT_POLICY, SourcePolicy } from '../../sources/boundary'
import { SourcesConfigSchema } from '../../sources/config'
import { defineOracle } from '../../sources/inprocess/defineOracle'
import { FROZEN, fakeFetch, summaryOf } from '../../sources/builtin/__tests__/fixtures'
import CompositeOracle from '../CompositeOracle'
import { logger } from '../../platform/logger'

const NOW = Date.parse('2026-11-29T01:00:00Z')

const summary = summaryOf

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

  it('merges two agencies\' separately configured sources into the world the retired in-code oracle built', async () => {
    const registry = quakesRegistry()
    const { payloads, close } = await open(registry, 'quakes')
    await vi.advanceTimersByTimeAsync(2000)
    expect(summary(worldOf(compositeOf(registry), 'quakes'))).toEqual({ entities: FROZEN.entities, relations: FROZEN.relations })
    payloads.forEach((payload) => expect(PayloadSchema.safeParse(payload).success).toBe(true))
    const health = payloads.flatMap((p) => p.type === 'delta' ? p.delta.upsertNodes ?? [] : []).filter((n) => n.kind === 'Source').at(-1)
    expect(health).toMatchObject({ id: 'Source:emsc', label: 'EMSC', attrs: { status: 'live' } })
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
      intents: [{
        intent: { intent: 'describe', label: 'Details', effect: 'read', result: 'details' },
        run: async (target) => ({ type: 'details', details: { sections: [{ title: 'Runbook', fields: [{ label: 'Service', value: (target as Node).id }] }] } }),
      }, {
        intent: { intent: 'expand', label: 'Show dependencies', on: 'service', effect: 'read', result: 'delta' },
        run: async (target) => ({ type: 'delta', delta: { upsertNodes: [{ id: 'c', kind: 'service', label: 'C', attrs: { owner: 'team-c' } }], upsertLinks: [{ source: (target as Node).id, target: 'c', kind: 'calls' }] } }),
      }],
      open: (_params, sink) => {
        sink({ type: 'snapshot', graph: { nodes: [{ id: 'a', kind: 'service', label: 'A', attrs: { owner: 'team-a' } }, { id: 'b', kind: 'service', label: 'B' }], links: [{ source: 'a', target: 'b', kind: 'calls' }] } })
        return () => {}
      },
    }],
  })

  const registryWith = (cap?: number, policy?: SourcePolicy) => {
    const registry = new OracleRegistry()
    registry.register(demo(), policy)
    const config = SourcesConfigSchema.parse({ composites: [{
      id: 'services', label: 'Services', sources: [{ id: 'net', label: 'Network', oracle: 'demo', context: 'live' }], fields: { node: ['owner'] }, ...(cap ? { cap } : {}),
      intents: [{ intent: 'expand', on: 'service', label: 'Dependencies', effect: 'read', result: 'facts', decomposition: 'owner' }],
      bindings: [{ intent: 'expand', source: 'net', action: 'expand' }],
    }] })
    registry.register(new CompositeOracle(config.composites, portOf(registry), { now: () => Date.now() }))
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
    const result = await (await registry.prepareAction({ oracleId: 'composite', contextId: 'services' }, { feed: 'f1', intent: 'net.expand', target: { node: 'service:a' }, params: {} }, target, { session: 's1', by: 'viewer' })).run()
    expect(result).toEqual({ type: 'message', text: '1 entity from Network added to your view only' })
    expect(nodesOf(first.payloads).get('service:c')).toMatchObject({ label: 'C', attrs: { owner: 'team-c' } })
    expect(nodesOf(second.payloads).has('service:c')).toBe(false)
    first.close()
    second.close()
  })

  it('refuse to run a member\'s read that its operator classifies as a write, since a composite cannot ask for confirmation', async () => {
    const registry = registryWith(undefined, { ...DEFAULT_POLICY, actions: { allow: ['describe'], write: ['expand'], allowWrite: ['expand'] } })
    const first = await open(registry, 'services', 's1', 'f1')
    await vi.advanceTimersByTimeAsync(500)
    const target = nodesOf(first.payloads).get('service:a') as Node
    await expect(registry.prepareAction({ oracleId: 'composite', contextId: 'services' }, { feed: 'f1', intent: 'net.expand', target: { node: 'service:a' }, params: {} }, target, { session: 's1', by: 'viewer' }).then((prepared) => prepared.run()))
      .rejects.toThrow('expand is a write, and a composite runs no writes')
    expect(nodesOf(first.payloads).has('service:c')).toBe(false)
    first.close()
  })

  it('audit an intent with the caller who asked for it', async () => {
    const registry = registryWith()
    const first = await open(registry, 'services', 's1', 'f1')
    await vi.advanceTimersByTimeAsync(500)
    const target = nodesOf(first.payloads).get('service:a') as Node
    const info = vi.spyOn(logger, 'info')
    await (await registry.prepareAction({ oracleId: 'composite', contextId: 'services' }, { feed: 'f1', intent: 'expand', target: { node: 'service:a' }, params: {} }, target, { session: 's1', by: 'agent' })).run()
    const intents = info.mock.calls.map(([fields]) => fields as unknown as Record<string, unknown>).filter((fields) => fields?.audit === 'intent')
    info.mockRestore()
    expect(intents.length).toBeGreaterThan(0)
    expect(intents.every((fields) => fields.by === 'agent')).toBe(true)
    first.close()
  })

  it('run an intent on the member that holds the entity, and add what it finds to the asking viewer only', async () => {
    const registry = registryWith()
    const first = await open(registry, 'services', 's1', 'f1')
    const second = await open(registry, 'services', 's2', 'f2')
    await vi.advanceTimersByTimeAsync(500)
    const target = nodesOf(first.payloads).get('service:a') as Node
    const answer = await (await registry.prepareAction({ oracleId: 'composite', contextId: 'services' }, { feed: 'f1', intent: 'expand', target: { node: 'service:a' }, params: {} }, target, { session: 's1', by: 'viewer' })).run()
    expect(answer).toEqual({ type: 'message', text: 'Network 1; 1 new' })
    expect(nodesOf(first.payloads).has('service:c')).toBe(true)
    expect(nodesOf(second.payloads).has('service:c')).toBe(false)
    expect(first.payloads.flatMap((p) => p.type === 'activity' ? [p.activity.kind] : [])).toEqual(['ExpandRequested', 'ExpandCompleted'])
    first.close()
    second.close()
  })

  it('attribute details to the sources that said them, with each member\'s own details', async () => {
    const registry = registryWith()
    const viewer = await open(registry, 'services')
    await vi.advanceTimersByTimeAsync(500)
    const target = nodesOf(viewer.payloads).get('service:a') as Node
    const result = await (await registry.prepareAction({ oracleId: 'composite', contextId: 'services' }, { feed: 'f1', intent: 'describe', target: { node: 'service:a' }, params: {} }, target, { session: 's1', by: 'viewer' })).run()
    expect(result.type === 'details' && result.details.sections.map((s) => s.title)).toEqual(['service', 'What Network said', 'Network: Runbook'])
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
