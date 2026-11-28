import { describe, it, expect, beforeEach } from 'vitest'
import { CONTRACT_VERSION, DEFAULT_LIMITS, Manifest, ParamsSchema, Payload } from '../../../contract'
import { DEFAULT_POLICY, SourcePolicy } from '../boundary'
import { defineOracle } from '../inprocess/defineOracle'
import { OracleAdapter, PayloadSink } from '../OracleAdapter'
import OracleRegistry from '../OracleRegistry'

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

const run = async (harness: Harness, params: Record<string, unknown> = {}): Promise<{ payloads: Payload[], close: () => void }> => {
  const payloads: Payload[] = []
  const close = await harness.registry.open({ collection: 'scripted', context: 'feed', isStream: true, params }, (p) => payloads.push(p))
  return { payloads, close }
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
    const { payloads } = await run(harness)
    expect(payloads.map((p) => p.type)).toEqual(['delta', 'delta', 'complete'])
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
    await expect(registry.open({ collection: 'nowhere', context: 'c', isStream: true, params: {} }, () => {})).rejects.toThrow('Unable to find oracle nowhere')
    await expect(registry.open({ collection: 'flaky', context: 'c', isStream: true, params: {} }, () => {})).rejects.toThrow('flaky has no context c')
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
