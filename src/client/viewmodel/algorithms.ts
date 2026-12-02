export interface Edge {
  source: string
  target: string
}

export interface GraphInput {
  nodes: ReadonlyArray<string>
  edges: ReadonlyArray<Edge>
}

export interface Visit {
  node: string
  depth: number
  // The edge it was reached along; none for where the search started.
  via?: Edge
}

const adjacency = (graph: GraphInput): Map<string, Array<{ node: string, edge: Edge }>> => {
  const out = new Map<string, Array<{ node: string, edge: Edge }>>(graph.nodes.map((node) => [node, []]))
  graph.edges.forEach((edge) => {
    out.get(edge.source)?.push({ node: edge.target, edge })
    out.get(edge.target)?.push({ node: edge.source, edge })
  })
  return out
}

/**
 * breadthFirst
 *
 * @description Every node reachable from the start, in order of how many edges away it is, each with the edge it was
 *              first reached along. Edges are followed either way.
 */

export const breadthFirst = (graph: GraphInput, start: string): Visit[] => {
  const next = adjacency(graph)
  if (!next.has(start)) { return [] }
  const seen = new Set([start]), order: Visit[] = [{ node: start, depth: 0 }]
  for (let i = 0; i < order.length; i++) {
    const { node, depth } = order[i]
    ;(next.get(node) ?? []).forEach(({ node: other, edge }) => {
      if (seen.has(other)) { return }
      seen.add(other)
      order.push({ node: other, depth: depth + 1, via: edge })
    })
  }
  return order
}

export interface Paths {
  distance: Map<string, number>
  // The edge each node's shortest path arrives along.
  via: Map<string, Edge>
}

/**
 * shortestPaths
 *
 * @description Dijkstra's shortest paths from the start, each edge weighing what `weight` says. With every edge weighing
 *              1 it finds the same distances a breadth-first search does.
 */

export const shortestPaths = (graph: GraphInput, start: string, weight: (edge: Edge) => number = () => 1): Paths => {
  const next = adjacency(graph)
  const distance = new Map<string, number>(), via = new Map<string, Edge>(), done = new Set<string>()
  if (!next.has(start)) { return { distance, via } }
  distance.set(start, 0)
  // A binary heap of [distance, node]; entries made stale by a shorter path are skipped when popped.
  const heap: Array<[number, string]> = [[0, start]]
  const push = (entry: [number, string]): void => {
    heap.push(entry)
    for (let i = heap.length - 1; i > 0;) {
      const up = (i - 1) >> 1
      if (heap[up][0] <= heap[i][0]) { break }
      ;[heap[up], heap[i]] = [heap[i], heap[up]]
      i = up
    }
  }
  const pop = (): [number, string] => {
    const top = heap[0], last = heap.pop() as [number, string]
    if (heap.length) {
      heap[0] = last
      for (let i = 0; ;) {
        const l = 2 * i + 1, r = l + 1
        let least = i
        if (l < heap.length && heap[l][0] < heap[least][0]) { least = l }
        if (r < heap.length && heap[r][0] < heap[least][0]) { least = r }
        if (least === i) { break }
        ;[heap[least], heap[i]] = [heap[i], heap[least]]
        i = least
      }
    }
    return top
  }
  while (heap.length) {
    const [best, node] = pop()
    if (done.has(node)) { continue }
    done.add(node)
    ;(next.get(node) ?? []).forEach(({ node: other, edge }) => {
      const d = best + weight(edge)
      if (d < (distance.get(other) ?? Infinity)) { distance.set(other, d); via.set(other, edge); push([d, other]) }
    })
  }
  return { distance, via }
}

export const pathTo = (paths: Paths, start: string, end: string): Edge[] => {
  const out: Edge[] = []
  let node = end
  while (node !== start) {
    const edge = paths.via.get(node)
    if (!edge) { return [] }
    out.unshift(edge)
    node = edge.source === node ? edge.target : edge.source
  }
  return out
}

/**
 * spanningForest
 *
 * @description Kruskal's minimum spanning tree of each connected piece, edges taken lightest first by `weight`, then
 *              in the order given. With every edge weighing 1, every spanning tree is a minimum one.
 */

export const spanningForest = (graph: GraphInput, weight: (edge: Edge) => number = () => 1): { edges: Edge[], pieces: number } => {
  const parent = new Map(graph.nodes.map((node) => [node, node]))
  const find = (node: string): string => {
    let root = node
    while (parent.get(root) !== root) { root = parent.get(root) as string }
    parent.set(node, root)
    return root
  }
  const edges: Edge[] = []
  ;[...graph.edges].map((edge, i) => ({ edge, i })).sort((a, b) => weight(a.edge) - weight(b.edge) || a.i - b.i).forEach(({ edge }) => {
    if (!parent.has(edge.source) || !parent.has(edge.target)) { return }
    const a = find(edge.source), b = find(edge.target)
    if (a === b) { return }
    parent.set(b, a)
    edges.push(edge)
  })
  return { edges, pieces: graph.nodes.length - edges.length }
}
