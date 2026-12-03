import { describe, it, expect, beforeEach } from 'vitest'
import { CONTRACT_VERSION, DEFAULT_LIMITS, Manifest, ParamsSchema, Payload } from '../../../contract'
import { BoundaryEvent, DEFAULT_POLICY, SourcePolicy } from '../boundary'
import { defineOracle } from '../inprocess/defineOracle'
import { OracleAdapter, PayloadSink } from '../OracleAdapter'
import OracleRegistry from '../OracleRegistry'
import { PAYLOAD_FIXTURES } from '../../../compose/__tests__/payloadFixtures'
import { gapsOf } from '../../../compose/gaps'
import { implicitOntology } from '../../../compose/ontology'

const PARAMS: ParamsSchema = { type: 'object', properties: { n: { type: 'integer', minimum: 1, maximum: 5, default: 1 } } }

const delta = (id: string) => ({ type: 'delta', delta: { upsertNodes: [{ id }] } })

interface Harness {
  registry: OracleRegistry
  script: unknown[]
  opened: () => number
  closed: () => number
}

// The same context, once as in-process code and once as an adapter standing in for a remote source.
const inProcess = (policy: Partial<SourcePolicy> = {}): Harness => {
  const state = { script: [] as unknown[], opened: 0, closed: 0 }
  const oracle = defineOracle({
    id: 'scripted',
    label: 'Scripted',
    contexts: [{
      id: 'feed', label: 'Feed', streamable: true, params: PARAMS, fields: { node: ['ok'] },
      open: (_params, sink) => { state.opened++; state.script.forEach((p) => sink(p)); return () => { state.closed++ } },
    }],
  })
  const registry = new OracleRegistry()
  registry.register(oracle, { ...DEFAULT_POLICY, ...policy })
  return { registry, script: state.script, opened: () => state.opened, closed: () => state.closed }
}

const remote = (policy: Partial<SourcePolicy> = {}): Harness => {
  const state = { script: [] as unknown[], opened: 0, closed: 0 }
  const manifest: Manifest = {
    contractVersion: CONTRACT_VERSION,
    oracle: { id: 'scripted', label: 'Scripted' },
    contexts: [{ id: 'feed', label: 'Feed', streamable: true, params: PARAMS }],
  }
  const adapter: OracleAdapter = {
    id: 'scripted',
    manifest: () => manifest,
    open: async (_context, _params, sink: PayloadSink) => { state.opened++; state.script.forEach((p) => sink(p)); return () => { state.closed++ } },
  }
  const registry = new OracleRegistry()
  registry.register(adapter, { ...DEFAULT_POLICY, fieldPolicy: { node: ['ok'] }, ...policy })
  return { registry, script: state.script, opened: () => state.opened, closed: () => state.closed }
}

const run = async (harness: Harness, params: Record<string, unknown> = {}): Promise<{ payloads: Payload[], reports: BoundaryEvent['type'][], close: () => void }> => {
  const payloads: Payload[] = [], reports: BoundaryEvent['type'][] = []
  const prepared = await harness.registry.prepare({ oracle: 'scripted', context: 'feed', params })
  const close = await prepared.start((p) => payloads.push(p), (event) => reports.push(event.type))
  return { payloads, reports, close }
}

describe.each([['an in-process oracle', inProcess], ['a remote adapter', remote]] as const)('the feed boundary, for %s', (_name, make) => {

  it('refuses params outside the context\'s schema before opening the source', async () => {
    const harness = make()
    await expect(run(harness, { n: 9 })).rejects.toThrow('n is above 5')
    expect(harness.opened()).toBe(0)
  })

  it('passes valid payloads, drops invalid ones, and keeps only allowed attrs', async () => {
    const harness = make()
    harness.script.push(
      { type: 'snapshot', graph: { nodes: [{ id: 'a', attrs: { ok: 1, secret: 2 } }], links: [] } },
      { type: 'delta', delta: { upsertNodes: [{ id: 'b', secret: true }] } },
      { contractVersion: '2', feed: 'f', seq: 3, type: 'complete' },
      { type: 'complete' },
    )
    const { payloads } = await run(harness)
    expect(payloads).toEqual([
      { type: 'snapshot', graph: { nodes: [{ id: 'a', attrs: { ok: 1 } }], links: [] } },
      { type: 'complete' },
    ])
  })

  it('drops payloads over the rate, but never the completion', async () => {
    const harness = make({ maxPayloadsPerSecond: 2 })
    harness.script.push(delta('a'), delta('b'), delta('c'), delta('d'), { type: 'complete' })
    const { payloads, reports } = await run(harness)
    expect(payloads.map((p) => p.type)).toEqual(['delta', 'delta', 'complete'])
    expect(reports).toEqual(['received', 'received', 'rateLimited', 'rateLimited', 'received'])
  })

  it('removes a node url that is not http(s), keeps the node and the feed, and reports it', async () => {
    const harness = make()
    harness.script.push(
      { type: 'snapshot', graph: { nodes: [{ id: 'a', url: 'javascript:alert(1)' }, { id: 'b', url: 'https://example.com/b' }], links: [] } },
      { type: 'delta', delta: { upsertNodes: [{ id: 'c', url: 'data:text/html,x' }] } },
      'junk',
    )
    const { payloads, reports } = await run(harness)
    expect(payloads).toEqual([
      { type: 'snapshot', graph: { nodes: [{ id: 'a' }, { id: 'b', url: 'https://example.com/b' }], links: [] } },
      { type: 'delta', delta: { upsertNodes: [{ id: 'c' }] } },
    ])
    expect(reports).toEqual(['invalid', 'received', 'invalid', 'received', 'invalid'])
  })

  it('ends the feed on a snapshot outside the contract', async () => {
    const harness = make()
    harness.script.push({ type: 'snapshot', graph: { nodes: [{ id: '' }], links: [] } }, delta('late'))
    const { payloads } = await run(harness)
    expect(payloads).toHaveLength(1)
    expect(payloads[0]).toMatchObject({ type: 'error', code: 'invalid-snapshot' })
    expect(harness.closed()).toBe(1)
  })

  it('gives up on a source that keeps sending invalid payloads', async () => {
    const harness = make({ maxInvalidPayloads: 2 })
    harness.script.push('junk', 'junk', 'junk', delta('late'))
    const { payloads, close } = await run(harness)
    expect(payloads).toEqual([{ type: 'error', code: 'invalid-payloads', message: 'The source keeps sending payloads outside the contract' }])
    expect(harness.closed()).toBe(1)
    close()
    expect(harness.closed()).toBe(1)
  })

  it('bounds payloads by the policy\'s limits', async () => {
    const harness = make({ limits: { ...DEFAULT_LIMITS, maxNodesPerMessage: 1 } })
    harness.script.push({ type: 'delta', delta: { upsertNodes: [{ id: 'a' }, { id: 'b' }] } }, delta('c'))
    const { payloads } = await run(harness)
    expect(payloads).toEqual([delta('c')])
  })
})

describe('OracleRegistry', () => {

  let registry: OracleRegistry
  let refreshes: number
  let available: boolean

  const flaky: OracleAdapter = {
    id: 'flaky',
    manifest: () => available ? { contractVersion: CONTRACT_VERSION, oracle: { id: 'flaky', label: 'Flaky' }, contexts: [] } : undefined,
    refresh: async () => { refreshes++; return available },
    open: () => () => {},
  }

  beforeEach(() => {
    registry = new OracleRegistry()
    refreshes = 0
    available = false
  })

  it('refuses an id already taken', () => {
    expect(registry.register(flaky)).toBe(true)
    expect(registry.register({ ...flaky })).toBe(false)
    expect(registry.ids()).toEqual(['flaky'])
  })

  it('refuses an unknown oracle or context', async () => {
    registry.register(flaky)
    available = true
    await expect(registry.open({ oracle: 'nowhere', context: 'c', params: {} }, () => {})).rejects.toThrow('Unable to find oracle nowhere')
    await expect(registry.open({ oracle: 'flaky', context: 'c', params: {} }, () => {})).rejects.toThrow('flaky has no context c')
  })

  it('serves each context\'s fields narrowed to the field policy', () => {
    const manifest: Manifest = {
      contractVersion: CONTRACT_VERSION,
      oracle: { id: 'fields', label: 'Fields' },
      contexts: [
        { id: 'declared', label: 'Declared', streamable: true, params: PARAMS, fields: { node: ['status', 'weight', 'owner'], activity: ['latencyMs'] } },
        { id: 'silent', label: 'Silent', streamable: true, params: PARAMS },
      ],
    }
    const adapter = (id: string): OracleAdapter => ({ id, manifest: () => ({ ...manifest, oracle: { id, label: id } }), open: () => () => {} })
    registry.register(adapter('policed'), { ...DEFAULT_POLICY, fieldPolicy: { node: ['status', 'weight'], link: [], activity: [] } })
    registry.register(adapter('empty'), { ...DEFAULT_POLICY, fieldPolicy: {} })
    registry.register(adapter('trusted'))

    const contexts = (id: string) => registry.listManifests().find((m) => m.oracle.id === id)?.contexts.map((c) => c.fields)
    expect(contexts('policed')).toEqual([{ node: ['status', 'weight'], activity: [] }, {}])
    expect(contexts('empty')).toEqual([{ node: [], activity: [] }, {}])
    expect(contexts('trusted')).toEqual([{ node: ['status', 'weight', 'owner'], activity: ['latencyMs'] }, undefined])
    expect(registry.withheld()).toEqual({
      policed: { declared: { node: 1, link: 0, activity: 1 } },
      empty: { declared: { node: 3, link: 0, activity: 1 } },
    })
  })

  it('never turns the field policy into a declaration, so it adds no gaps and no properties', () => {
    const manifest: Manifest = {
      contractVersion: CONTRACT_VERSION,
      oracle: { id: 'quiet', label: 'Quiet' },
      contexts: [{ id: 'live', label: 'Live', streamable: true, params: PARAMS, fields: { node: [{ key: 'status', label: 'Status' }] }, kinds: { node: [{ kind: 'host' }] } }],
    }
    registry.register({ id: 'quiet', manifest: () => manifest, open: () => () => {} }, { ...DEFAULT_POLICY, fieldPolicy: { node: ['status', 'owner'], activity: ['latencyMs', 'bytes'] } })
    const served = registry.listManifests().filter((m) => m.oracle.id === 'quiet')
    expect(served[0].contexts[0].fields).toEqual({ node: [{ key: 'status', label: 'Status' }] })
    expect(gapsOf(served)).toEqual([])
    expect(implicitOntology(served[0].contexts[0]).entities?.[0].properties?.map((p) => p.key)).toEqual(['status'])
  })

  it('keeps descriptors for the fields that pass, and filters backlog attrs on a snapshot', async () => {
    const manifest: Manifest = {
      contractVersion: CONTRACT_VERSION,
      oracle: { id: 'described', label: 'Described' },
      contexts: [{ id: 'feed', label: 'Feed', streamable: true, params: PARAMS, fields: { node: [{ key: 'status', role: 'health' }, 'owner'], activity: ['latencyMs'] } }],
    }
    const payloads: Payload[] = []
    registry.register({
      id: 'described',
      manifest: () => manifest,
      open: (_c, _p, sink) => {
        sink({ type: 'snapshot', graph: { nodes: [{ id: 'a' }], links: [] }, activities: [{ id: '1', at: '2026-11-28T00:00:00Z', kind: 'k', node: 'a', attrs: { latencyMs: 3, secret: 1 } }] })
        return () => {}
      },
    }, { ...DEFAULT_POLICY, fieldPolicy: { node: ['status'], activity: ['latencyMs'] } })
    expect(registry.listManifests()[0].contexts[0].fields).toEqual({ node: [{ key: 'status', role: 'health' }], activity: ['latencyMs'] })
    await registry.open({ oracle: 'described', context: 'feed', params: {} }, (p) => payloads.push(p))
    expect(payloads[0].type === 'snapshot' && payloads[0].activities?.[0].attrs).toEqual({ latencyMs: 3 })
  })

  it('lists only reachable oracles, and retries an unreachable one at most once per interval', async () => {
    registry.register(flaky)
    expect(registry.listManifests()).toEqual([])

    await registry.refreshUnavailable(60000)
    await registry.refreshUnavailable(60000)
    expect(refreshes).toBe(1)

    available = true
    await registry.refreshUnavailable(0)
    expect(registry.listManifests().map((m) => m.oracle.id)).toEqual(['flaky'])
  })
})

describe('the feed boundary and the shared payload fixtures', () => {
  PAYLOAD_FIXTURES.forEach(({ name, raw, accepted, nodeUrl }) => {
    it(name, async () => {
      const registry = new OracleRegistry()
      registry.register(defineOracle({ id: 'fixture', label: 'Fixture', contexts: [{ id: 'one', label: 'One', streamable: false, open: (_params, sink) => { sink(raw); return () => {} } }] }))
      const received: Payload[] = [], events: BoundaryEvent[] = []
      await (await registry.prepare({ oracle: 'fixture', context: 'one', params: {} })).start((payload) => received.push(payload), (event) => events.push(event))
      const snapshot = received.find((payload) => payload.type === 'snapshot')
      expect(!!snapshot).toBe(accepted)
      if (snapshot?.type === 'snapshot') { expect(snapshot.graph.nodes[0].url).toBe(nodeUrl) }
    })
  })
})
