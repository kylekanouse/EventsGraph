import { Random, fork } from '../../supplynetwork/domain/random'
import { Process } from './process'

export const GRAPH_MODELS = ['uniform', 'preferential', 'smallWorld'] as const

export type GraphModel = typeof GRAPH_MODELS[number]

export const MAX_VERTICES: number = 5000

export const MIN_VERTICES: number = 10

// Each new vertex brings this many edges under preferential attachment; it starts from a triangle.
export const ATTACHMENTS: number = 2

export type RandomGraphEvent =
  | { type: 'VertexAdded', v: number }
  | { type: 'EdgeAdded', a: number, b: number }
  // Two components of two or more vertices joined by the edge a–b; a vertex joining alone is only an edge.
  | { type: 'ComponentsMerged', a: number, b: number, into: number, from: number, sizes: [number, number] }
  | { type: 'GiantFormed', a: number, b: number, size: number }

export interface RandomGraphState {
  readonly model: GraphModel
  readonly n: number
  readonly vertices: number
  readonly edges: ReadonlyArray<[number, number]>
  degree(v: number): number
  componentOf(v: number): number
  sizeOf(component: number): number
  members(component: number): ReadonlyArray<number>
  largest(): number
}

const pairKey = (a: number, b: number): number => a < b ? a * MAX_VERTICES + b : b * MAX_VERTICES + a

/**
 * randomGraph
 *
 * @description A graph that grows one step at a time from a seed. uniform: n vertices, one random edge a step, n
 *              edges in all (Erdős–Rényi), so the giant component appears near n/2 edges. preferential: from a
 *              triangle, one vertex a step joining two vertices chosen in proportion to their degree
 *              (Barabási–Albert), to n vertices. smallWorld: a ring where each vertex joins its two nearest
 *              neighbours on each side, with one random shortcut a step, n/4 in all (Newman–Watts). No self-loops and
 *              no edge twice; components are kept by union–find.
 */

export const randomGraph = (model: GraphModel, n: number, seed: number): Process<RandomGraphEvent> & { state(): RandomGraphState } => {
  if (!Number.isInteger(n) || n < MIN_VERTICES || n > MAX_VERTICES) { throw new RangeError(`a random graph has a whole number of vertices from ${MIN_VERTICES} to ${MAX_VERTICES}`) }
  const length = model === 'uniform' ? n : model === 'preferential' ? n - 3 : Math.floor(n / 4)

  let random: Random
  let vertices: number
  let steps: number
  let edges: Array<[number, number]>
  let pairs: Set<number>
  let degree: Int32Array
  let parent: Int32Array
  let members: Map<number, number[]>
  let endpoints: number[]
  let giant: boolean

  const find = (v: number): number => {
    let root = v
    while (parent[root] !== root) { root = parent[root] }
    while (parent[v] !== root) { const next = parent[v]; parent[v] = root; v = next }
    return root
  }

  const largest = (): number => Math.max(...[...members.values()].map((list) => list.length))

  // Joins a and b, smaller into larger, and says what the join did.
  const join = (a: number, b: number): RandomGraphEvent[] => {
    edges.push([a, b])
    pairs.add(pairKey(a, b))
    degree[a]++
    degree[b]++
    endpoints.push(a, b)
    const events: RandomGraphEvent[] = [{ type: 'EdgeAdded', a, b }]
    let ra = find(a), rb = find(b)
    if (ra === rb) { return events }
    let big = members.get(ra) as number[], small = members.get(rb) as number[]
    if (small.length > big.length) { [ra, rb] = [rb, ra]; [big, small] = [small, big] }
    const sizes: [number, number] = [big.length, small.length]
    parent[rb] = ra
    small.forEach((v) => big.push(v))
    members.delete(rb)
    if (sizes[1] >= 2) { events.push({ type: 'ComponentsMerged', a, b, into: ra, from: rb, sizes }) }
    if (!giant && big.length > n / 2) {
      giant = true
      events.push({ type: 'GiantFormed', a, b, size: big.length })
    }
    return events
  }

  const addVertex = (): number => {
    const v = vertices++
    members.set(v, [v])
    return v
  }

  const reset = (): void => {
    random = fork(seed, `randomgraph:${model}:${n}`)
    vertices = 0
    steps = 0
    edges = []
    pairs = new Set()
    degree = new Int32Array(n)
    parent = Int32Array.from({ length: n }, (_v, i) => i)
    members = new Map()
    endpoints = []
    giant = false
    if (model === 'uniform') { for (let i = 0; i < n; i++) { addVertex() } }
    if (model === 'preferential') {
      for (let i = 0; i < 3; i++) { addVertex() }
      join(0, 1); join(1, 2); join(2, 0)
    }
    if (model === 'smallWorld') {
      for (let i = 0; i < n; i++) { addVertex() }
      for (let i = 0; i < n; i++) { join(i, (i + 1) % n); join(i, (i + 2) % n) }
    }
  }

  const unlinkedPair = (): [number, number] => {
    for (;;) {
      const a = random.int(0, n - 1), b = random.int(0, n - 1)
      if (a !== b && !pairs.has(pairKey(a, b))) { return [a, b] }
    }
  }

  const step = (): RandomGraphEvent[] => {
    if (steps >= length) { return [] }
    steps++
    if (model === 'preferential') {
      const targets = new Set<number>()
      while (targets.size < ATTACHMENTS) { targets.add(random.pick(endpoints)) }
      const v = addVertex()
      return [{ type: 'VertexAdded', v }, ...[...targets].flatMap((t) => join(v, t))]
    }
    const [a, b] = unlinkedPair()
    return join(a, b)
  }

  reset()
  return {
    get stepCount() { return steps },
    length,
    step,
    reset,
    state: () => ({
      model, n,
      get vertices() { return vertices },
      get edges() { return edges },
      degree: (v) => degree[v],
      componentOf: (v) => find(v),
      sizeOf: (component) => members.get(find(component))?.length ?? 0,
      members: (component) => members.get(find(component)) ?? [],
      largest,
    }),
  }
}
