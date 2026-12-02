import { describe, expect, it } from 'vitest'
import { GraphInput, breadthFirst, pathTo, shortestPaths, spanningForest } from '../algorithms'

// a – b – c – d, a – e – d, and f on its own.
const GRAPH: GraphInput = {
  nodes: ['a', 'b', 'c', 'd', 'e', 'f'],
  edges: [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }, { source: 'c', target: 'd' }, { source: 'a', target: 'e' }, { source: 'e', target: 'd' }],
}

describe('graph algorithms over any graph', () => {

  it('search breadth first, each node once, by edges either way, each with the edge it came along', () => {
    const order = breadthFirst(GRAPH, 'a')
    expect(order.map((v) => [v.node, v.depth])).toEqual([['a', 0], ['b', 1], ['e', 1], ['c', 2], ['d', 2]])
    expect(order[4].via).toEqual({ source: 'e', target: 'd' })
    expect(breadthFirst(GRAPH, 'zzz')).toEqual([])
  })

  it('find shortest paths, with unit weights matching the breadth-first depths, and heavier edges avoided', () => {
    const paths = shortestPaths(GRAPH, 'a')
    breadthFirst(GRAPH, 'a').forEach((v) => expect(paths.distance.get(v.node)).toBe(v.depth))
    expect(paths.distance.has('f')).toBe(false)
    expect(pathTo(paths, 'a', 'd')).toEqual([{ source: 'a', target: 'e' }, { source: 'e', target: 'd' }])
    const heavy = shortestPaths(GRAPH, 'a', (edge) => edge.source === 'e' ? 10 : 1)
    expect(heavy.distance.get('d')).toBe(3)
    expect(pathTo(heavy, 'a', 'd').map((e) => e.target)).toEqual(['b', 'c', 'd'])
  })

  it('span each connected piece with one fewer edge than its nodes, lightest edges first', () => {
    const forest = spanningForest(GRAPH)
    expect(forest.edges).toHaveLength(4)
    expect(forest.pieces).toBe(2)
    const weighted = spanningForest(GRAPH, (edge) => edge.source === 'c' ? 10 : 1)
    expect(weighted.edges).not.toContainEqual({ source: 'c', target: 'd' })
  })
})
