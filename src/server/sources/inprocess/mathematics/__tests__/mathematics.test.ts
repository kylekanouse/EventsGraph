import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ManifestSchema, Payload, entityType } from '../../../../../contract'
import GraphState from '../../../../session/GraphState'
import { buildRegistry } from '../../..'
import { BoundaryEvent } from '../../../boundary'

type Registry = ReturnType<typeof buildRegistry>

const open = async (registry: Registry, context: string, params: Record<string, unknown>, feed: string) => {
  const payloads: Payload[] = [], events: BoundaryEvent[] = []
  const close = await (await registry.prepare({ oracle: 'mathematics', context, params })).start((p) => payloads.push(p), (e) => events.push(e), { session: 'viewer', feed })
  return { payloads, events, close }
}

// Applies every payload as the session does, so a payload that breaks the graph rules fails the test.
const applied = (payloads: Payload[]): GraphState => {
  const graph = new GraphState()
  payloads.forEach((payload) => {
    const check = payload.type === 'snapshot' ? graph.applySnapshot(payload.graph)
      : payload.type === 'delta' ? graph.applyDelta(payload.delta)
        : payload.type === 'activity' ? graph.checkActivity(payload.activity) : { ok: true as const }
    expect(check).toEqual({ ok: true })
  })
  return graph
}

const activities = (payloads: Payload[]) => payloads.flatMap((p) => p.type === 'activity' ? [p.activity] : [])

const ask = async (registry: Registry, context: string, feed: string, intent: string, params: Record<string, unknown> = {}) => (await registry.prepareAction(
  { oracleId: 'mathematics', contextId: context }, { feed, intent, target: { scene: true }, params }, undefined, { session: 'viewer', by: 'assistant' },
)).run()

describe('the mathematics oracle', () => {

  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('serves a valid manifest whose every view and playback intent survives the checks', () => {
    const manifest = buildRegistry().listManifests().find((m) => m.oracle.id === 'mathematics')
    expect(ManifestSchema.safeParse(manifest).success).toBe(true)
    expect(manifest?.oracle.label).toBe('Demo: Mathematics')
    expect(manifest?.contexts.map((c) => [c.id, c.views?.map((v) => v.id)])).toEqual([['times-tables', ['clock']], ['growth-race', ['race']], ['random-graph', ['free', 'components']], ['galton-board', ['board']], ['sieve', ['square', 'cloud']],
      ['prime-intervals', ['tree-over-line']], ['stern-brocot', ['tree-over-line', 'tree']], ['pascal', ['triangle']], ['collatz', ['tree', 'steps', 'peak']]])
    manifest?.contexts.filter((context) => context.id !== 'prime-intervals').forEach((context) => {
      expect(context.intents?.slice(0, 6).map((i) => [i.intent, i.target, i.effect, i.result])).toEqual(['play', 'pause', 'step', 'back', 'restart', 'speed'].map((id) => [id, 'scene', 'read', 'message']))
    })
  })

  it('declares an identity slot for every type it shows', () => {
    const ontology = buildRegistry().ontology()
    ;['Residue', 'Linear', 'Linearithmic', 'Quadratic', 'Exponential', 'Factorial', 'Vertex', 'Peg', 'Bin', 'Ball', 'Expected', 'Unsieved', 'SievedPrime', 'SievedPrimePower', 'SievedComposite', 'Interval', 'ListedPrime', 'ListedNumber', 'Fraction', 'PascalEntry', 'CollatzNumber'].forEach((type) => expect(entityType(ontology, type)?.identity).toBeDefined())
  })

  it('draws a times table chord by chord in the viewer\'s own run, every payload within the contract and the graph rules', async () => {
    const feed = await open(buildRegistry(), 'times-tables', { n: 120, m: 2 }, 'f-times')
    const first = feed.payloads[0]
    expect(first.type === 'snapshot' && [first.graph.nodes.length, first.graph.links.length]).toEqual([120, 0])
    vi.advanceTimersByTime(10_000)
    feed.close()
    expect(feed.events.filter((e) => e.type !== 'received')).toEqual([])
    const graph = applied(feed.payloads)
    expect(graph.linkCount).toBe(119)
    expect(graph.link('7', '14')?.label).toBe('7 × 2 ≡ 14 (mod 120)')
    expect(graph.node('60')?.attrs).toMatchObject({ residue: 60, turn: 180, image: 0, preimages: 2 })
    const kinds = activities(feed.payloads).map((a) => a.kind)
    expect(kinds.filter((k) => k === 'ChordDrawn')).toHaveLength(119)
    expect(kinds.filter((k) => k === 'FixedPoint')).toHaveLength(1)
    expect(kinds.filter((k) => k === 'FigureCompleted')).toHaveLength(1)
  })

  it('draws the viewer\'s own run again with another multiplier, chords and all replaced', async () => {
    const registry = buildRegistry()
    const feed = await open(registry, 'times-tables', { n: 120, m: 2 }, 'f-mult')
    const other = await open(registry, 'times-tables', { n: 120, m: 2 }, 'f-other')
    vi.advanceTimersByTime(10_000)
    expect(await ask(registry, 'times-tables', 'f-mult', 'multiplier', { m: 3 })).toEqual({ type: 'message', text: 'Drawing k → 3k mod 120. Playing at 25 steps a second from step 0 of 120.' })
    const replaced = feed.payloads.length - 1
    expect(feed.payloads[replaced].type === 'snapshot' && feed.payloads[replaced].graph.links).toEqual([])
    vi.advanceTimersByTime(10_000)
    const graph = applied(feed.payloads)
    expect(graph.link('7', '21')).toBeDefined()
    expect(graph.link('7', '14')).toBeUndefined()
    expect(applied(other.payloads).link('7', '14')).toBeDefined()
    await expect(ask(registry, 'times-tables', 'f-mult', 'multiplier', { m: 11 })).rejects.toThrow(/m must be one of/)
    feed.close()
    other.close()
    const small = await open(registry, 'times-tables', { n: 10, m: 3 }, 'f-small')
    await expect(ask(registry, 'times-tables', 'f-small', 'multiplier', { m: 10 })).rejects.toThrow(/below n/)
    small.close()
  })

  it('sieves 2..100 in the viewer\'s own run, every composite crossed out once by its smallest prime, the rest prime', async () => {
    const registry = buildRegistry()
    const feed = await open(registry, 'sieve', { n: 100, speed: 25 }, 'f-sieve')
    const first = feed.payloads[0]
    expect(first.type === 'snapshot' && first.graph.nodes.every((n) => n.kind === 'Unsieved' && n.attrs?.factors === undefined)).toBe(true)
    vi.advanceTimersByTime(10_000)
    expect(feed.events.filter((e) => e.type !== 'received')).toEqual([])
    const graph = applied(feed.payloads)
    const nodes = graph.toGraph().nodes
    expect(nodes.filter((n) => n.kind === 'SievedPrime')).toHaveLength(25)
    expect(nodes.filter((n) => n.kind === 'Unsieved')).toHaveLength(0)
    expect(graph.linkCount).toBe(99 - 25)
    expect(graph.node('91')?.attrs).toMatchObject({ crossedBy: 7, factors: '7 · 13', smallestPrime: '7' })
    expect(graph.link('91', '7')).toBeDefined()
    expect(activities(feed.payloads).filter((a) => a.kind === 'SievingBy').map((a) => a.node)).toEqual(['2', '3', '5', '7'])
    const answer = await ask(registry, 'sieve', 'f-sieve', 'back')
    expect(answer).toEqual({ type: 'message', text: `Back to step ${4 + 74 - 1 + 1} of ${4 + 74 + 1}.` })
    feed.close()
  })

  it('goes back to the same state as replaying from the start', async () => {
    const registry = buildRegistry()
    const a = await open(registry, 'sieve', { n: 60, speed: 10 }, 'f-a1')
    vi.advanceTimersByTime(3_000)
    await ask(registry, 'sieve', 'f-a1', 'pause')
    await ask(registry, 'sieve', 'f-a1', 'back')
    const backed = a.payloads[a.payloads.length - 1]
    const b = await open(registry, 'sieve', { n: 60, speed: 10 }, 'f-b1')
    await ask(registry, 'sieve', 'f-b1', 'pause')
    for (let i = 0; i < 29; i++) { await ask(registry, 'sieve', 'f-b1', 'step') }
    await ask(registry, 'sieve', 'f-b1', 'step')
    await ask(registry, 'sieve', 'f-b1', 'back')
    const replayed = b.payloads[b.payloads.length - 1]
    expect(backed.type).toBe('snapshot')
    expect(backed.type === 'snapshot' && replayed.type === 'snapshot' && backed.graph).toEqual(replayed.type === 'snapshot' ? replayed.graph : undefined)
    a.close()
    b.close()
  })

  it('refuses a multiplier that is not below n when the feed starts', async () => {
    await expect(open(buildRegistry(), 'times-tables', { n: 10, m: 10 }, 'f-bad')).rejects.toThrow(/below n/)
  })

  it('races to 100 with every value exact where it is whole, every overtaking a milestone', async () => {
    const feed = await open(buildRegistry(), 'growth-race', { upTo: 100, speed: 25 }, 'f-race')
    vi.advanceTimersByTime(10_000)
    feed.close()
    expect(feed.events.filter((e) => e.type !== 'received')).toEqual([])
    const graph = applied(feed.payloads)
    expect(graph.nodeCount).toBe(5 * 99)
    expect(graph.node('100! (n!)')?.attrs).toMatchObject({ n: 100, digits: 158, approx: '9.33… × 10^157 (158 digits)', log10: 157.9700 })
    expect(String(graph.node('100! (n!)')?.attrs?.exact)).toMatch(/^93326215443944152681/)
    expect(graph.node('8 log₂ 8 (n log₂ n)')?.attrs).toMatchObject({ approx: '24' })
    expect(graph.toGraph().nodes.filter((n) => n.label).map((n) => n.label).sort()).toEqual(['100 log₂ 100', '100!', '100', '100²', '2¹⁰⁰'].sort())
    expect(graph.node('8 log₂ 8 (n log₂ n)')?.attrs?.exact).toBeUndefined()
    const overtakes = activities(feed.payloads).filter((a) => a.kind === 'Overtook').map((a) => a.label)
    expect(overtakes).toContain('2ⁿ passes n² at n = 5: 32 > 25')
    expect(overtakes).toContain('n! passes 2ⁿ at n = 4: 24 > 16')
  })

  it('answers playback for the asking viewer\'s run only', async () => {
    const registry = buildRegistry()
    const a = await open(registry, 'growth-race', { upTo: 100, speed: 10 }, 'f-a')
    const b = await open(registry, 'growth-race', { upTo: 100, speed: 10 }, 'f-b')
    vi.advanceTimersByTime(1000)
    expect(await ask(registry, 'growth-race', 'f-a', 'pause')).toEqual({ type: 'message', text: 'Paused at step 10 of 99.' })
    vi.advanceTimersByTime(1000)
    const nodes = (payloads: Payload[]) => applied(payloads).nodeCount
    expect([nodes(a.payloads), nodes(b.payloads)]).toEqual([50, 100])
    expect(await ask(registry, 'growth-race', 'f-a', 'back')).toEqual({ type: 'message', text: 'Back to step 9 of 99.' })
    expect(a.payloads.at(-1)?.type).toBe('snapshot')
    expect(nodes(a.payloads)).toBe(45)
    expect(await ask(registry, 'growth-race', 'f-a', 'step')).toEqual({ type: 'message', text: 'Stepped to step 10 of 99.' })
    expect(await ask(registry, 'growth-race', 'f-a', 'speed', { speed: 25 })).toEqual({ type: 'message', text: 'Speed set to 25 steps a second; paused at step 10 of 99.' })
    await expect(ask(registry, 'growth-race', 'f-a', 'speed', { speed: 3 })).rejects.toThrow(/speed must be one of/)
    await expect(ask(registry, 'growth-race', 'f-none', 'play')).rejects.toThrow(/Open this context/)
    a.close()
    b.close()
    await expect(ask(registry, 'growth-race', 'f-a', 'play')).rejects.toThrow(/Open this context/)
  })

  it('grows a random graph with at most one delta a second, every vertex a join touched updated, within the graph rules', async () => {
    const feed = await open(buildRegistry(), 'random-graph', { model: 'uniform', n: 2000, speed: 25 }, 'f-graph')
    vi.advanceTimersByTime(90_000)
    feed.close()
    expect(feed.events.filter((e) => e.type !== 'received')).toEqual([])
    const graph = applied(feed.payloads)
    expect([graph.nodeCount, graph.linkCount]).toEqual([2000, 2000])
    const deltas = feed.payloads.filter((p) => p.type === 'delta').length
    expect(deltas).toBeLessThanOrEqual(81)
    expect(deltas).toBeGreaterThan(70)
    const sizes = new Map<string, number>()
    graph.toGraph().nodes.forEach((node) => { const c = String(node.attrs?.component); sizes.set(c, (sizes.get(c) ?? 0) + 1) })
    graph.toGraph().nodes.forEach((node) => expect(node.attrs?.componentSize).toBe(sizes.get(String(node.attrs?.component))))
    const kinds = activities(feed.payloads).map((a) => a.kind)
    expect(kinds).toContain('GiantFormed')
    expect(kinds).toContain('ComponentsMerged')
  })

  it('drops Galton balls into stacks with each bin\'s expected count beside it, within the graph rules', async () => {
    const feed = await open(buildRegistry(), 'galton-board', { rows: 12, balls: 500, speed: 25 }, 'f-galton')
    expect(feed.payloads[0].type === 'snapshot' && feed.payloads[0].graph.nodes.length).toBe(78 + 13 + 13)
    vi.advanceTimersByTime(25_000)
    feed.close()
    expect(feed.events.filter((e) => e.type !== 'received')).toEqual([])
    const graph = applied(feed.payloads)
    const nodes = graph.toGraph().nodes
    expect(nodes.filter((n) => n.kind === 'Ball')).toHaveLength(500)
    expect(nodes.filter((n) => n.kind === 'Bin').reduce((sum, n) => sum + Number(n.attrs?.count), 0)).toBe(500)
    expect(graph.node('e6')?.attrs).toMatchObject({ expected: 112.8, up: 1 })
    expect(nodes.filter((n) => n.label).map((n) => n.kind).sort()).toEqual([...Array(13).fill('Bin'), ...Array(13).fill('Expected')])
    const first = feed.payloads[0]
    expect(first.type === 'snapshot' && first.graph.nodes.find((n) => n.id === 'e6')?.attrs).toMatchObject({ expected: 0, up: 0 })
    expect(graph.linkCount).toBe(2 * 78)
  })
})
