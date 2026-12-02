import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ManifestSchema, Payload } from '../../../../../contract'
import { buildRegistry } from '../../..'
import { BoundaryEvent } from '../../../boundary'
import { CONTEXT_ID } from '../manifest'
import { NumberDeps, NumberHubs } from '../NumberHub'
import { HOP_TICKS } from '../adapter/activity'

const open = async (registry: ReturnType<typeof buildRegistry>, params: Record<string, unknown>, feed: string) => {
  const payloads: Payload[] = [], events: BoundaryEvent[] = []
  const close = await (await registry.prepare({ oracle: 'numbercloud', context: CONTEXT_ID, params })).start((p) => payloads.push(p), (e) => events.push(e), { session: 'viewer', feed })
  return { payloads, events, close }
}

const activities = (payloads: Payload[]) => payloads.flatMap((p) => p.type === 'activity' ? [p.activity] : [])

describe('the number cloud oracle', () => {

  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('has a valid manifest with the cloud, levels, spiral and plot views, all served', () => {
    const manifest = buildRegistry().listManifests().find((m) => m.oracle.id === 'numbercloud')
    expect(ManifestSchema.safeParse(manifest).success).toBe(true)
    expect(manifest?.oracle.label).toBe('Demo: Number cloud')
    expect(manifest?.oracle.description).toMatch(/^Mathematics, not measurements/)
    const context = manifest?.contexts.find((c) => c.id === CONTEXT_ID)
    expect(context?.views?.map((v) => v.id)).toEqual(['cloud', 'levels', 'spiral', 'levels-line', 'ulam', 'prime-count', 'departure'])
    expect(context?.intents?.map((i) => i.intent)).toEqual(['factor'])
  })

  it('caps the routine kinds in the deployment\'s ontology', () => {
    const occurrences = buildRegistry().ontology().occurrences ?? []
    const retained = occurrences.filter((o) => o.retain).map((o) => o.type)
    expect(retained).toEqual(expect.arrayContaining(['FactorStep', 'SieveCross']))
    expect(retained).not.toContain('PrimeReached')
    expect(retained).not.toContain('SievePrime')
  })

  it('sends xl as one snapshot of 19,999 nodes and 47,864 links that the boundary accepts', async () => {
    const feed = await open(buildRegistry(), { size: 'xl' }, 'f1')
    feed.close()
    expect(feed.events.filter((e) => e.type === 'invalid')).toEqual([])
    const snapshot = feed.payloads[0]
    expect(snapshot.type).toBe('snapshot')
    if (snapshot.type !== 'snapshot') { return }
    expect(snapshot.graph.nodes).toHaveLength(19999)
    expect(snapshot.graph.links).toHaveLength(47864)
  })

  it.each(['walks', 'sieve'])('streams a minute of %s at xl with nothing rate limited or refused, every activity on the graph', async (story) => {
    const feed = await open(buildRegistry(), { size: 'xl', story }, `f-${story}`)
    vi.advanceTimersByTime(60_000)
    feed.close()
    expect(feed.events.filter((e) => e.type === 'rateLimited')).toEqual([])
    expect(feed.events.filter((e) => e.type === 'invalid')).toEqual([])
    const snapshot = feed.payloads[0]
    if (snapshot.type !== 'snapshot') { throw new Error('no snapshot') }
    const nodes = new Set(snapshot.graph.nodes.map((n) => n.id))
    const links = new Set(snapshot.graph.links.map((l) => `${l.source}>${l.target}`))
    const sent = activities(feed.payloads)
    expect(sent.length).toBeGreaterThan(5000)
    expect(sent.length).toBeLessThanOrEqual(6000)
    sent.forEach((a) => {
      if (a.node !== undefined) { expect(nodes.has(a.node)).toBe(true) } else { expect(links.has(`${a.source}>${a.target}`)).toBe(true) }
    })
    const kinds = new Set(sent.map((a) => a.kind))
    expect([...kinds].sort()).toEqual(story === 'walks' ? ['FactorStep', 'PrimeReached'] : ['SieveCross', 'SievePrime'])
  })

  it('sieves in order: each prime up to √N, then the composites it is the smallest factor of', async () => {
    const feed = await open(buildRegistry(), { size: 'small', story: 'sieve' }, 'f-order')
    vi.advanceTimersByTime(60_000)
    feed.close()
    const pass = activities(feed.payloads)
    const primes = pass.filter((a) => a.kind === 'SievePrime').map((a) => Number(a.node))
    expect(primes.slice(0, 5)).toEqual([2, 3, 5, 7, 11])
    expect(primes.every((p) => p * p <= 2000)).toBe(true)
    const firstPass = pass.slice(0, pass.findIndex((a, i) => i > 0 && a.kind === 'SievePrime' && a.node === '2'))
    expect(firstPass.filter((a) => a.kind === 'SieveCross')).toHaveLength(1999 - 303)
  })

  it('walks down to a prime one hop at a time, each hop a division by a prime factor', async () => {
    const feed = await open(buildRegistry(), { size: 'medium', story: 'walks' }, 'f-walk')
    vi.advanceTimersByTime(10_000)
    feed.close()
    activities(feed.payloads).filter((a) => a.kind === 'FactorStep').forEach((a) => {
      expect(Number(a.source) / Number(a.target)).toBe(a.attrs?.prime)
    })
  })

  it('shares one stream between viewers of one size and story, and stops it with the last viewer', () => {
    let now = 0, next = 0
    const timers = new Map<number, () => void>()
    const deps: NumberDeps = { now: () => now, setInterval: (run) => { timers.set(++next, run); return next }, clearInterval: (handle) => { timers.delete(handle as number) } }
    const hubs = new NumberHubs(deps)
    const a: Payload[] = [], b: Payload[] = [], c: Payload[] = []
    const closeA = hubs.subscribe({ size: 'small', story: 'walks' }, (p) => a.push(p as Payload))
    const tick = (count: number) => { for (let i = 0; i < count; i++) { now += 100; timers.forEach((run) => run()) } }
    tick(HOP_TICKS * 10)
    const closeB = hubs.subscribe({ size: 'small', story: 'walks' }, (p) => b.push(p as Payload))
    const closeC = hubs.subscribe({ size: 'small', story: 'sieve' }, (p) => c.push(p as Payload))
    expect(timers.size).toBe(2)
    const before = a.length
    tick(20)
    expect(b.slice(1)).toEqual(a.slice(before))
    const late = b[0]
    expect(late.type === 'snapshot' && late.activities?.every((x) => x.kind === 'PrimeReached')).toBe(true)
    expect(late.type === 'snapshot' && late.activities?.length).toBeGreaterThan(0)
    closeA()
    closeB()
    closeB()
    expect(timers.size).toBe(1)
    closeC()
    expect(timers.size).toBe(0)
    expect(hubs.running()).toEqual([])
  })

  it('factors 360 and refuses what is not an integer from 2 to 20,000', async () => {
    const registry = buildRegistry()
    const feed = await open(registry, { size: 'small' }, 'f-factor')
    const ask = async (node: string) => (await registry.prepareAction(
      { oracleId: 'numbercloud', contextId: CONTEXT_ID }, { feed: 'f-factor', intent: 'factor', target: { node }, params: {} }, { id: node }, { session: 'viewer', by: 'viewer' },
    )).run()
    const answer = await ask('360')
    expect(answer.type).toBe('details')
    if (answer.type !== 'details') { return }
    expect(answer.details.sections.map((s) => s.title)).toEqual(['Number', 'Divisors', 'Primes up to it', 'In this graph'])
    const value = (title: string, label: string) => {
      const section = answer.details.sections.find((s) => s.title === title)
      return section && 'fields' in section ? section.fields.find((f) => f.label === label)?.value : undefined
    }
    expect(value('Number', 'Factorisation')).toBe('2³ · 3² · 5')
    expect(value('Divisors', 'Divisor count')).toBe(24)
    expect(value('Divisors', 'Divisors')).toBe('1, 2, 3, 4, 5, 6, 8, 9, 10, 12, 15, 18, 20, 24, 30, 36, 40, 45, 60, 72, 90, 120, 180, 360')
    expect(value('Divisors', 'Sum of divisors')).toBe(1170)
    expect(value('Divisors', 'Abundance')).toMatch(/^Abundant/)
    expect(value('In this graph', 'Links down to')).toBe('180 (÷ 2), 120 (÷ 3), 72 (÷ 5)')
    expect(value('In this graph', 'Level')).toBe('6')
    expect(value('Primes up to it', 'Primes up to it')).toBe(72)
    expect(value('Primes up to it', 'Estimate n / ln n')).toBe(61.2)
    expect(value('Primes up to it', 'Departure from the estimate')).toBe(10.8)
    await expect(ask('1')).rejects.toThrow(/integers from 2 to 20,000/)
    await expect(ask('20001')).rejects.toThrow(/integers from 2 to 20,000/)
    feed.close()
  })

  it('refuses params outside the schema before anything opens', async () => {
    await expect(buildRegistry().prepare({ oracle: 'numbercloud', context: CONTEXT_ID, params: { size: 'huge' } })).rejects.toThrow(/size must be one of/)
    await expect(buildRegistry().prepare({ oracle: 'numbercloud', context: CONTEXT_ID, params: { story: 'collatz' } })).rejects.toThrow(/story must be one of/)
  })
})
