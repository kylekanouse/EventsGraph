import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ManifestSchema, Payload, healthField } from '../../../../../contract'
import { buildRegistry } from '../../..'
import { BoundaryEvent } from '../../../boundary'
import { CONTEXT_ID } from '../manifest'

const open = async (registry: ReturnType<typeof buildRegistry>, params: Record<string, unknown>, feed: string) => {
  const payloads: Payload[] = [], events: BoundaryEvent[] = []
  const close = await (await registry.prepare({ oracle: 'supplynetwork', context: CONTEXT_ID, params })).start((p) => payloads.push(p), (e) => events.push(e), { session: 'viewer', feed })
  return { payloads, events, close }
}

describe('the supply network oracle', () => {

  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('has a valid manifest whose four views all survive the view checks', () => {
    const manifest = buildRegistry().listManifests().find((m) => m.oracle.id === 'supplynetwork')
    expect(ManifestSchema.safeParse(manifest).success).toBe(true)
    const context = manifest?.contexts.find((c) => c.id === CONTEXT_ID)
    expect(context?.views?.map((v) => v.id)).toEqual(['map', 'globe', 'tiers', 'network'])
    expect(healthField(context?.fields?.node)?.health).toEqual({ 'ok': 'ok', 'at-risk': 'warning', 'disrupted': 'critical', 'closed': 'inactive' })
    expect(context?.kinds?.activity?.find((k) => k.kind === 'Replenishment')?.retain).toEqual({ count: 60 })
    expect(manifest?.oracle.description).toMatch(/Synthetic/)
  })

  it('caps routine flow in the deployment\'s ontology, so the event log keeps the exceptions', () => {
    const occurrences = buildRegistry().ontology().occurrences ?? []
    const retained = occurrences.filter((o) => o.retain).map((o) => o.type)
    expect(retained).toEqual(expect.arrayContaining(['Delivery', 'Replenishment', 'Shipment']))
    expect(retained.filter((type) => ['StockOut', 'HubClosed', 'Delay', 'Expedite'].includes(type))).toEqual([])
  })

  it('streams a port closure through the feed boundary with nothing rate limited or refused', async () => {
    const registry = buildRegistry()
    const feed = await open(registry, { scale: 'small', scenario: 'port-closure' }, 'f1')
    vi.advanceTimersByTime(90_000)
    feed.close()
    expect(feed.events.filter((e) => e.type === 'rateLimited')).toEqual([])
    expect(feed.events.filter((e) => e.type === 'invalid')).toEqual([])
    expect(feed.payloads[0].type).toBe('snapshot')
    expect(feed.payloads.filter((p) => p.type === 'activity' && p.activity.kind === 'HubClosed')).toHaveLength(1)
    expect(feed.payloads.length).toBeGreaterThan(4000)
  })

  it('refuses params outside the schema before anything opens', async () => {
    await expect(buildRegistry().prepare({ oracle: 'supplynetwork', context: CONTEXT_ID, params: { scale: 'huge' } })).rejects.toThrow(/scale must be one of/)
  })

  it('answers describe and impact for the world the asking feed shows', async () => {
    const registry = buildRegistry()
    const feed = await open(registry, { scale: 'small', scenario: 'port-closure', seed: 3 }, 'f2')
    vi.advanceTimersByTime(60_000)
    const ask = async (action: string, node: string) => (await registry.prepareAction(
      { oracleId: 'supplynetwork', contextId: CONTEXT_ID }, { feed: 'f2', intent: action, target: { node }, params: {} }, { id: node }, { session: 'viewer', by: 'viewer' },
    )).run()
    const described = await ask('describe', 'Hub:rotterdam')
    expect(described.type === 'details' && described.details.sections.map((s) => s.title)).toEqual(['Synthetic data', 'Port or airport', 'Status', 'Network', 'Scenario'])
    const closed = feed.payloads.find((p) => p.type === 'activity' && p.activity.kind === 'HubClosed')
    const hub = closed?.type === 'activity' ? closed.activity.node as string : ''
    const impact = await ask('impact', hub)
    expect(impact.type === 'details' && impact.details.sections[1].title).toMatch(/^Impact of /)
    await expect((await registry.prepareAction(
      { oracleId: 'supplynetwork', contextId: CONTEXT_ID }, { feed: 'other', intent: 'impact', target: { node: hub }, params: {} }, { id: hub }, { session: 'viewer', by: 'viewer' },
    )).run()).rejects.toThrow('Open the supply network demo in this feed first.')
    feed.close()
  })

  it('runs operator controls on every running world', async () => {
    const registry = buildRegistry()
    const listed = registry.listControls().find((c) => c.oracle === 'supplynetwork')
    expect(listed?.controls.map((c) => c.id)).toEqual(['closeHub', 'reopenHub', 'failSupplier', 'demandSpike', 'recoverAll'])
    const a = await open(registry, { scale: 'small', scenario: 'steady' }, 'f3')
    const b = await open(registry, { scale: 'small', scenario: 'steady', seed: 2 }, 'f4')
    expect(await registry.runControl('supplynetwork', CONTEXT_ID, 'closeHub', { hub: 'hamburg' }, { by: 'operator' })).toBe('Closed Hamburg in 2 of 2 running worlds.')
    await expect(registry.runControl('supplynetwork', CONTEXT_ID, 'closeHub', { hub: 'atlantis' }, { by: 'operator' })).rejects.toThrow(/hub must be one of/)
    expect(await registry.runControl('supplynetwork', CONTEXT_ID, 'recoverAll', {}, { by: 'operator' })).toBe('Recovered everything in 2 of 2 running worlds.')
    a.close()
    b.close()
    expect(await registry.runControl('supplynetwork', CONTEXT_ID, 'recoverAll', {}, { by: 'operator' })).toMatch(/^No demo world is running/)
  })
})
