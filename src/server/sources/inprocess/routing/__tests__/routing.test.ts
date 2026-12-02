import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Activity, Node, Payload, PayloadSchema } from '../../../../../contract'
import OracleRegistry from '../../../OracleRegistry'
import { createRouting } from '../routing'
import { FetchLike, SocketLike, loadRouting } from '../routingClients'
import { RouteWindow, pathOf, routingGraph } from '../routingGraph'
import { CAIDA_FIRST, CAIDA_SECOND, RIPESTAT } from './answers'

const NOW = Date.parse('2026-11-29T12:00:00Z')

const answer = (body: unknown, status: number = 200) => ({ ok: status < 400, status, json: async () => body })

const fakeFetch = (calls: string[], fail: { caida?: boolean, ripestat?: boolean } = {}): FetchLike => async (url, init) => {
  calls.push(`${url} ${init?.body ?? ''}`)
  if (url.includes('stat.ripe.net')) { return fail.ripestat ? answer({}, 503) : answer(RIPESTAT) }
  if (fail.caida) { return answer({}, 502) }
  return answer(String(init?.body).includes('focus:') ? CAIDA_FIRST : CAIDA_SECOND)
}

class FakeSocket implements SocketLike {
  onopen: (() => void) | null = null
  onmessage: ((event: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: ((event: unknown) => void) | null = null
  sent: string[] = []
  closed = false
  send(data: string): void { this.sent.push(data) }
  close(): void { this.closed = true }
  emit(message: unknown): void { this.onmessage?.({ data: JSON.stringify(message) }) }
}

const update = (path: unknown[], extra: Record<string, unknown> = {}) => ({
  type: 'ris_message',
  data: { timestamp: NOW / 1000, peer_asn: '49434', host: 'rrc21.ripe.net', type: 'UPDATE', path, announcements: [{ next_hop: 'x', prefixes: ['2001:798::/32'] }], withdrawals: [], ...extra },
})

const nodesOf = (payloads: Payload[]): Map<string, Node> => {
  const nodes = new Map<string, Node>()
  payloads.forEach((p) => {
    if (p.type === 'snapshot') { nodes.clear(); p.graph.nodes.forEach((n) => nodes.set(n.id, n)) }
    if (p.type === 'delta') { p.delta.removeNodes?.forEach((id) => nodes.delete(id)); p.delta.upsertNodes?.forEach((n) => nodes.set(n.id, n)) }
  })
  return nodes
}

describe('the routing world around a focus network', () => {

  it('places CAIDA\'s neighbours by relationship, adds networks only RIPEstat saw, and a ring of customers\' customers', async () => {
    const calls: string[] = []
    const loaded = await loadRouting(fakeFetch(calls), '20965')
    expect(loaded.caida).toEqual({ ok: true })
    const graph = routingGraph(loaded.snapshot!)
    const node = (asn: string) => graph.nodes.find((n) => n.id === `Network:${asn}`)
    expect(node('20965')?.attrs).toMatchObject({ hops: 0, relation: 'focus', tier: 'Transit', cone: 617, name: 'GEANT' })
    expect(node('11537')?.attrs).toMatchObject({ hops: 1, relation: 'provider', tier: 'Large transit', reportedBy: 'CAIDA + RIPEstat', ripestatPower: 512 })
    expect(node('293')?.attrs).toMatchObject({ relation: 'peer', reportedBy: 'CAIDA' })
    expect(node('559')?.attrs).toMatchObject({ relation: 'customer', tier: 'Access' })
    expect(node('513')).toMatchObject({ label: 'CERN (AS513)', attrs: { hops: 1, relation: 'adjacent', reportedBy: 'RIPEstat' } })
    expect(graph.nodes.filter((n) => n.attrs?.hops === 2).map((n) => n.attrs?.name)).toEqual(['MWN-AS', 'UNIKL', 'Fraunhofer-Cluster-BW'])
    const link = (source: string, target: string) => graph.links.find((l) => l.source === `Network:${source}` && l.target === `Network:${target}`)
    expect(link('11537', '20965')?.kind).toBe('provides')
    expect(link('20965', '680')?.kind).toBe('provides')
    expect(link('293', '20965')?.kind).toBe('peers')
    expect(link('20965', '513')?.kind).toBe('adjacent')
    expect(link('680', '12816')?.kind).toBe('provides')
    const second = calls.find((c) => c.includes('l680'))
    expect(second).toContain('sort: \\"-relationship\\"')
    expect(second).toContain('a513: asn(asn: \\"513\\")')
  })

  it('keeps the busiest neighbours within its limits', async () => {
    const loaded = await loadRouting(fakeFetch([]), '20965')
    const graph = routingGraph(loaded.snapshot!, { firstRing: 3, secondPerNetwork: 1, secondRing: 1 })
    expect(graph.nodes.filter((n) => n.attrs?.hops === 1).map((n) => n.attrs?.asn)).toEqual([11537, 680, 559])
    expect(graph.nodes.filter((n) => n.attrs?.hops === 2).map((n) => n.attrs?.asn)).toEqual([12816])
  })

  it('names a failed source rather than hiding it: no CAIDA, no world; no RIPEstat, no RIPEstat attributes', async () => {
    expect(await loadRouting(fakeFetch([], { caida: true }), '20965')).toMatchObject({ caida: { ok: false, error: 'CAIDA AS Rank answered 502' }, ripestat: { ok: true } })
    const partial = await loadRouting(fakeFetch([], { ripestat: true }), '20965')
    expect(partial.ripestat).toEqual({ ok: false, error: 'RIPEstat answered 503' })
    expect(routingGraph(partial.snapshot!).nodes.some((n) => n.attrs?.reportedBy !== 'CAIDA')).toBe(false)
    await expect(loadRouting(fakeFetch([]), '20965"}')).rejects.toThrow(/not an AS number/)
  })
})

describe('routing updates', () => {

  it('flattens AS sets and drops repeats from prepending', () => {
    expect(pathOf([49434, [2603, 21320], 21320, 20965, 20965])).toEqual(['49434', '2603', '21320', '20965'])
    expect(pathOf('nope')).toEqual([])
  })

  it('counts updates per network over the window, and marks each hop that is a link, in the link\'s direction', () => {
    const window = new RouteWindow(15 * 60_000, 12)
    window.add({ at: NOW, peer: '49434', path: ['49434', '2603', '21320', '20965'], announced: 2, withdrawn: 0 })
    const inGraph = new Set(['2603', '21320', '20965'])
    const links: Record<string, [string, string]> = { '20965>21320': ['Network:21320', 'Network:20965'] }
    const { touched, activities } = window.take((asn) => inGraph.has(asn), (a, b) => links[`${a}>${b}`], NOW)
    expect(touched.sort()).toEqual(['20965', '21320', '2603'])
    expect(activities.map((a: Activity) => [a.kind, a.source, a.target])).toEqual([['RouteAnnounced', 'Network:21320', 'Network:20965']])
    expect(window.count('20965', NOW)).toBe(1)
    expect(window.count('20965', NOW + 16 * 60_000)).toBe(0)
  })
})

describe('the routing context', () => {

  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW) })
  afterEach(() => { vi.useRealTimers() })

  const setup = (fail: { caida?: boolean } = {}) => {
    const sockets: FakeSocket[] = []
    const registry = new OracleRegistry()
    registry.register(createRouting({ fetch: fakeFetch([], fail), open: () => { const s = new FakeSocket(); sockets.push(s); return s }, now: () => Date.now(), focus: '20965' }))
    const open = async (session: string, feed: string) => {
      const payloads: Payload[] = []
      const close = await (await registry.prepare({ oracle: 'routing', context: 'routing-live', params: {} })).start((p) => payloads.push(p), undefined, { session, feed })
      return { payloads, close }
    }
    return { registry, sockets, open }
  }

  it('shares one world, subscribes RIS Live to the focus, and draws its updates as trails and counts', async () => {
    const { sockets, open } = setup()
    const first = await open('s1', 'f1')
    await vi.advanceTimersByTimeAsync(10)
    expect(sockets).toHaveLength(1)
    sockets[0].onopen?.()
    expect(JSON.parse(sockets[0].sent[0])).toEqual({ type: 'ris_subscribe', data: { path: '20965', type: 'UPDATE' } })
    const second = await open('s2', 'f2')
    await vi.advanceTimersByTimeAsync(10)
    expect(sockets).toHaveLength(1)
    expect(nodesOf(second.payloads).get('Network:680')?.attrs).toMatchObject({ tier: 'Regional', relation: 'customer' })
    sockets[0].emit(update([49434, 12816, 680, 20965]))
    await vi.advanceTimersByTimeAsync(5000)
    const trails = first.payloads.flatMap((p) => p.type === 'activity' ? [p.activity] : [])
    expect(trails.map((a) => [a.source, a.target])).toEqual([['Network:20965', 'Network:680'], ['Network:680', 'Network:12816']])
    sockets[0].emit(update([49434, 2603, 293, 20965]))
    await vi.advanceTimersByTimeAsync(5000)
    expect(first.payloads.flatMap((p) => p.type === 'activity' ? [[p.activity.source, p.activity.target]] : []).at(-1)).toEqual(['Network:293', 'Network:20965'])
    expect(nodesOf(first.payloads).get('Network:680')?.attrs).toMatchObject({ updates: 1 })
    expect(nodesOf(first.payloads).get('Source:rislive')?.attrs).toMatchObject({ status: 'live', received: 2 })
    ;[...first.payloads, ...second.payloads].forEach((p) => expect(PayloadSchema.safeParse(p).success).toBe(true))
    first.close()
    expect(sockets[0].closed).toBe(false)
    second.close()
    expect(sockets[0].closed).toBe(true)
  })

  it('shows CAIDA as failed, with no networks, when it cannot be reached', async () => {
    const { open } = setup({ caida: true })
    const viewer = await open('s1', 'f1')
    await vi.advanceTimersByTimeAsync(10)
    const nodes = nodesOf(viewer.payloads)
    expect([...nodes.values()].filter((n) => n.kind === 'Network')).toEqual([])
    expect(nodes.get('Source:caida')?.attrs).toMatchObject({ status: 'failed', lastError: 'CAIDA AS Rank answered 502' })
    viewer.close()
  })

  it('declares tiers and rings views, details attributed to each source, and links out to both', async () => {
    const { registry, open } = setup()
    const context = registry.listManifests().find((m) => m.oracle.id === 'routing')?.contexts[0]
    expect(context?.views?.map((v) => [v.id, v.space?.system])).toEqual([['tiers', 'cartesian'], ['rings', 'polar']])
    expect(context?.intents?.map((i) => i.intent)).toEqual(['describe', 'openRipestat', 'openAsRank'])
    const viewer = await open('s1', 'f1')
    await vi.advanceTimersByTimeAsync(10)
    const target = nodesOf(viewer.payloads).get('Network:11537') as Node
    const result = await (await registry.prepareAction({ oracleId: 'routing', contextId: 'routing-live' }, { feed: 'f1', intent: 'describe', target: { node: target.id }, params: {} }, target, { session: 's1', by: 'viewer' })).run()
    expect(result.type === 'details' && result.details.sections.map((s) => s.title)).toEqual(['Network', 'What CAIDA AS Rank said', 'What RIPEstat said', 'Routing updates (RIS Live)', 'How it was placed'])
    viewer.close()
  })
})
