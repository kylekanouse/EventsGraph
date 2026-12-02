import { describe, expect, it } from 'vitest'
import { binomial, galtonBoard } from '../domain/galton'
import { GraphModel, RandomGraphEvent, randomGraph } from '../domain/randomGraph'

const runAll = <E>(process: { step(): E[], stepCount: number, length: number }): E[][] => {
  const steps: E[][] = []
  while (process.stepCount < process.length) { steps.push(process.step()) }
  return steps
}

describe('a random graph', () => {

  const checkInvariants = (model: GraphModel, n: number) => {
    const graph = randomGraph(model, n, 7)
    runAll(graph)
    const state = graph.state()
    const keys = state.edges.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`)
    expect(state.edges.every(([a, b]) => a !== b)).toBe(true)
    expect(new Set(keys).size).toBe(keys.length)
    let degrees = 0
    for (let v = 0; v < state.vertices; v++) { degrees += state.degree(v) }
    expect(degrees).toBe(2 * state.edges.length)
    const roots = new Set(Array.from({ length: state.vertices }, (_v, v) => state.componentOf(v)))
    expect([...roots].reduce((sum, root) => sum + state.sizeOf(root), 0)).toBe(state.vertices)
    state.edges.forEach(([a, b]) => expect(state.componentOf(a)).toBe(state.componentOf(b)))
    return state
  }

  it('never loops or doubles an edge, and keeps its components whole, in every model', () => {
    expect(checkInvariants('uniform', 1000).edges).toHaveLength(1000)
    const preferential = checkInvariants('preferential', 500)
    expect([preferential.vertices, preferential.edges.length]).toEqual([500, 3 + 2 * 497])
    expect(preferential.largest()).toBe(500)
    const small = checkInvariants('smallWorld', 400)
    expect(small.edges).toHaveLength(2 * 400 + 100)
  })

  it('forms a giant component in the uniform model soon after the edges pass half the vertices', () => {
    const graph = randomGraph('uniform', 2000, 3)
    const steps = runAll(graph)
    const giant = steps.findIndex((events) => events.some((e) => e.type === 'GiantFormed'))
    expect(giant + 1).toBeGreaterThan(1000)
    expect(giant + 1).toBeLessThan(1600)
    expect(graph.state().largest()).toBeGreaterThan(1500)
  })

  it('reports a join only between components of two or more, with the larger first', () => {
    const merges = runAll(randomGraph('uniform', 1000, 5)).flat().filter((e): e is Extract<RandomGraphEvent, { type: 'ComponentsMerged' }> => e.type === 'ComponentsMerged')
    expect(merges.length).toBeGreaterThan(0)
    merges.forEach((e) => { expect(e.sizes[1]).toBeGreaterThanOrEqual(2); expect(e.sizes[0]).toBeGreaterThanOrEqual(e.sizes[1]) })
  })

  it('grows hubs under preferential attachment that a uniform graph of the same size lacks', () => {
    const top = (model: GraphModel) => { const g = randomGraph(model, 2000, 1); runAll(g); const s = g.state(); return Math.max(...Array.from({ length: s.vertices }, (_v, v) => s.degree(v))) }
    expect(top('preferential')).toBeGreaterThan(3 * top('uniform'))
  })

  it('repeats exactly for a seed, and differs for another', () => {
    const edges = (seed: number) => { const g = randomGraph('uniform', 300, seed); runAll(g); return g.state().edges.map((e) => e.join('-')) }
    const graph = randomGraph('preferential', 300, 9)
    const first = runAll(graph)
    graph.reset()
    expect(runAll(graph)).toEqual(first)
    expect(edges(1)).toEqual(edges(1))
    expect(edges(1)).not.toEqual(edges(2))
    expect(() => randomGraph('uniform', 5001, 1)).toThrow(RangeError)
  })
})

describe('a Galton board', () => {

  it('counts binomial coefficients exactly', () => {
    expect([binomial(12, 6), binomial(20, 10), binomial(4, 0), binomial(4, 5)]).toEqual([924, 184756, 1, 0])
  })

  it('drops every ball into a bin, stacks them one on another, and expects the binomial counts', () => {
    const board = galtonBoard(12, 4096, 2)
    const steps = runAll(board)
    const state = board.state()
    expect(steps.every((events) => events.filter((e) => e.type === 'BallLanded').length === 1 && events.length === 12)).toBe(true)
    const counts = Array.from({ length: 13 }, (_v, k) => state.count(k))
    expect(counts.reduce((a, b) => a + b, 0)).toBe(4096)
    expect([state.expected(6), state.expected(0)]).toEqual([924, 1])
    expect(state.ball(4095).height).toBe(state.count(state.ball(4095).bin) - 1)
    const mean = counts.reduce((sum, c, k) => sum + c * k, 0) / 4096
    expect(Math.abs(mean - 6)).toBeLessThan(0.1)
  })

  it('puts the tallest stack in bin 6 for the bell curve lesson\'s board, which its prediction step names', () => {
    const board = galtonBoard(12, 1000, 1)
    runAll(board)
    const counts = Array.from({ length: 13 }, (_v, k) => board.state().count(k))
    expect(counts.indexOf(Math.max(...counts))).toBe(6)
  })

  it('repeats exactly for a seed, after a reset', () => {
    const board = galtonBoard(8, 300, 4)
    const first = runAll(board)
    board.reset()
    expect(board.state().dropped).toBe(0)
    expect(runAll(board)).toEqual(first)
    expect(() => galtonBoard(21, 10, 1)).toThrow(RangeError)
    expect(() => galtonBoard(12, 10001, 1)).toThrow(RangeError)
  })
})
