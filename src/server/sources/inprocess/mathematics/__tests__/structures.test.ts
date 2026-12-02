import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Payload } from '../../../../../contract'
import GraphState from '../../../../session/GraphState'
import { buildRegistry } from '../../..'
import { BoundaryEvent } from '../../../boundary'
import { collatz } from '../domain/collatz'
import { pascal } from '../domain/pascal'
import { childrenOf, decades, primesIn } from '../domain/primeIntervals'
import { sternBrocot } from '../domain/sternBrocot'

type Registry = ReturnType<typeof buildRegistry>

const runAll = <E>(process: { step(): E[], stepCount: number, length: number }): void => { while (process.stepCount < process.length) { process.step() } }

const open = async (registry: Registry, context: string, params: Record<string, unknown>, feed: string) => {
  const payloads: Payload[] = [], events: BoundaryEvent[] = []
  const close = await (await registry.prepare({ oracle: 'mathematics', context, params })).start((p) => payloads.push(p), (e) => events.push(e), { session: 'viewer', feed })
  return { payloads, events, close }
}

const applied = (payloads: Payload[], graph: GraphState = new GraphState()): GraphState => {
  payloads.forEach((payload) => {
    const check = payload.type === 'snapshot' ? graph.applySnapshot(payload.graph) : payload.type === 'delta' ? graph.applyDelta(payload.delta) : payload.type === 'activity' ? graph.checkActivity(payload.activity) : { ok: true as const }
    expect(check).toEqual({ ok: true })
  })
  return graph
}

describe('the Stern–Brocot tree', () => {

  it('holds every fraction once, in lowest terms, each the mediant of its neighbours', () => {
    const tree = sternBrocot(4)
    runAll(tree)
    const fractions = tree.state().fractions.map((f) => `${f.p}/${f.q}`)
    expect(fractions).toEqual(['1/1', '1/2', '2/1', '1/3', '2/3', '3/2', '3/1', '1/4', '2/5', '3/5', '3/4', '4/3', '5/3', '5/2', '4/1'])
    expect(new Set(fractions).size).toBe(fractions.length)
    const gcd = (a: number, b: number): number => b ? gcd(b, a % b) : a
    tree.state().fractions.forEach((f) => expect(gcd(f.p, f.q)).toBe(1))
    expect(tree.state().fractions.find((f) => f.p === 3 && f.q === 5)?.path).toBe('LRL')
  })
})

describe('Pascal\'s triangle', () => {

  it('adds each entry from the two above it, exactly, beyond what a double holds', () => {
    const triangle = pascal(128, 2)
    runAll(triangle)
    const state = triangle.state()
    expect(state.entry(4, 2)).toBe(6n)
    expect(state.entry(127, 63).toString()).toHaveLength(38)
    expect(state.entry(2 ** 6, 0) % 2n).toBe(1n)
    for (let k = 1; k < 64; k++) { expect(state.entry(64, k) % 2n).toBe(0n) }
  })
})

describe('the Collatz tree', () => {

  it('follows 27 to 1 in 111 steps, peaking at 9,232, and every start it follows reaches 1', () => {
    const tree = collatz(100)
    runAll(tree)
    const values = tree.state().values
    expect(values.get(27)).toEqual({ steps: 111, peak: 9232 })
    expect(values.get(1)).toEqual({ steps: 0, peak: 1 })
    for (let n = 1; n <= 100; n++) { expect(values.has(n)).toBe(true) }
    const longest = collatz(1000)
    runAll(longest)
    expect(longest.state().values.get(871)?.steps).toBe(178)
  })
})

describe('prime intervals', () => {

  it('count the primes in each decade below ten million: 4, 21, 143, 1,061, 8,363, 68,906, 586,081', () => {
    expect(decades().map(primesIn)).toEqual([4, 21, 143, 1061, 8363, 68906, 586081])
  })

  it('cut an interval into the next power of ten down, and one of ten or fewer into its numbers', () => {
    const [, tens] = decades()
    const children = childrenOf(tens) as Array<{ start: number, end: number }>
    expect(children.map((c) => c.start)).toEqual([10, 20, 30, 40, 50, 60, 70, 80, 90])
    expect(childrenOf({ ...children[0], depth: 1 })).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19])
    expect(children.reduce((sum, c) => sum + primesIn(c), 0)).toBe(21)
  })
})

describe('the new mathematics contexts', () => {

  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it.each([
    ['stern-brocot', { depth: 8, speed: 25 }, 255],
    ['pascal', { rows: 64, m: 2, speed: 25 }, 64 * 65 / 2],
    ['collatz', { starts: 100, speed: 25 }, undefined],
  ] as const)('run %s to the end within the contract and the graph rules', async (context, params, nodes) => {
    const feed = await open(buildRegistry(), context, params, `f-${context}`)
    vi.advanceTimersByTime(20_000)
    feed.close()
    expect(feed.events.filter((e) => e.type !== 'received')).toEqual([])
    const graph = applied(feed.payloads)
    if (nodes) { expect(graph.nodeCount).toBe(nodes) } else { expect(graph.node('27')?.attrs).toMatchObject({ steps: 111, peak: 9232 }) }
  })

  it('show Pascal\'s entries exactly as text, with their remainder as a nominal value', async () => {
    const feed = await open(buildRegistry(), 'pascal', { rows: 128, m: 3, speed: 25 }, 'f-p')
    vi.advanceTimersByTime(10_000)
    feed.close()
    const graph = applied(feed.payloads)
    expect(String(graph.node('C(127,63)')?.attrs?.exact)).toHaveLength(38)
    expect(graph.node('C(4,2)')?.attrs).toMatchObject({ exact: '6', residue: '0' })
  })

  it('expand and collapse an interval for the asking viewer only, within the viewer\'s budget', async () => {
    const registry = buildRegistry()
    const a = await open(registry, 'prime-intervals', {}, 'f-ia'), b = await open(registry, 'prime-intervals', {}, 'f-ib')
    const ask = async (feed: string, intent: string, node: string) => (await registry.prepareAction(
      { oracleId: 'mathematics', contextId: 'prime-intervals' }, { feed, intent, target: { node }, params: {} }, { id: node, kind: 'Interval' }, { session: 'viewer', by: 'viewer' },
    )).run()
    const graph = applied(a.payloads)
    expect(graph.nodeCount).toBe(7)
    expect(graph.node('10 to 99')?.attrs).toMatchObject({ primes: 21 })
    const expanded = await ask('f-ia', 'expand', '10 to 99')
    expect(expanded.type === 'delta' && expanded.delta.upsertNodes?.map((n) => n.id)).toEqual(['10 to 19', '20 to 29', '30 to 39', '40 to 49', '50 to 59', '60 to 69', '70 to 79', '80 to 89', '90 to 99'])
    if (expanded.type === 'delta') { expect(graph.applyDelta(expanded.delta)).toEqual({ ok: true }) }
    const numbers = await ask('f-ia', 'expand', '10 to 19')
    expect(numbers.type === 'delta' && numbers.delta.upsertNodes?.filter((n) => n.kind === 'ListedPrime').map((n) => n.id)).toEqual(['11', '13', '17', '19'])
    if (numbers.type === 'delta') { graph.applyDelta(numbers.delta) }
    expect(await ask('f-ia', 'expand', '10 to 99')).toEqual({ type: 'delta', delta: {} })
    await expect(ask('f-ib', 'expand', '10 to 19')).rejects.toThrow(/your view shows/)
    const collapsed = await ask('f-ia', 'collapse', '10 to 99')
    expect(collapsed.type === 'delta' && collapsed.delta.removeNodes).toHaveLength(9 + 10)
    if (collapsed.type === 'delta') { graph.applyDelta(collapsed.delta) }
    expect(graph.nodeCount).toBe(7)
    const queue = ['1,000,000 to 9,999,999']
    const expandAll = async (): Promise<void> => {
      while (queue.length) {
        const answer = await ask('f-ia', 'expand', queue.shift() as string)
        if (answer.type === 'delta') { queue.push(...(answer.delta.upsertNodes ?? []).filter((n) => n.kind === 'Interval').map((n) => n.id)) }
      }
    }
    await expect(expandAll()).rejects.toThrow(/more than 2,000 intervals and numbers/)
    a.close()
    b.close()
  })
})
