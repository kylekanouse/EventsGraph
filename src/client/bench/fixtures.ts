import IGraphData from '../../server/domain/IGraphData'
import IGraphNode from '../../server/domain/IGraphNode'
import IGraphLink from '../../server/domain/IGraphLink'
import IEventData from '../../server/domain/IEventData'

export type FixtureKind = 'scalefree' | 'clustered'

export interface BenchParams {
  kind: FixtureKind
  nodes: number
  seed: number
  rate: number
  seconds: number
  delta: number
  renderer: string
}

const NODE_TYPES: string[] = ['service', 'user', 'data', 'queue']

const DEFAULTS: BenchParams = {
  kind: 'scalefree',
  nodes: 1000,
  seed: 1,
  rate: 100,
  seconds: 10,
  delta: 100,
  renderer: 'legacy',
}

const MAX_NODES: number = 200000

export const createRandom = (seed: number): (() => number) => {
  let a = seed >>> 0
  return (): number => {
    a = (a + 0x6D2B79F5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const toInt = (value: string | null, fallback: number, min: number, max: number): number => {
  const n = (value === null) ? NaN : Number(value)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.floor(n))) : fallback
}

export const parseBenchParams = (search: string): BenchParams | undefined => {

  const query = new URLSearchParams(search)
  const bench = query.get('bench')

  if (bench === null) { return undefined }

  const kind: FixtureKind = (bench === 'clustered') ? 'clustered' : 'scalefree'

  return {
    kind,
    nodes: toInt(query.get('nodes'), DEFAULTS.nodes, 2, MAX_NODES),
    seed: toInt(query.get('seed'), DEFAULTS.seed, 0, 2 ** 31),
    rate: toInt(query.get('rate'), DEFAULTS.rate, 0, 100000),
    seconds: toInt(query.get('seconds'), DEFAULTS.seconds, 1, 600),
    delta: toInt(query.get('delta'), DEFAULTS.delta, 0, MAX_NODES),
    renderer: query.get('renderer') || DEFAULTS.renderer,
  }
}

const createNode = (index: number, group: number, random: () => number, prefix: string = 'n'): IGraphNode => ({
  id: prefix + index,
  label: 'Node ' + prefix + index,
  val: 1 + Math.floor(random() * 10),
  group,
  type: NODE_TYPES[index % NODE_TYPES.length],
  desc: '',
  icon: '',
  url: '',
})

const linkCount = (random: () => number): number => (random() < 0.5) ? 1 : 2

const addLink = (links: IGraphLink[], seen: Set<string>, source: string, target: string): void => {
  if (source === target) { return }
  const key = source < target ? source + '|' + target : target + '|' + source
  if (seen.has(key)) { return }
  seen.add(key)
  links.push({ source, target, label: source + ' → ' + target })
}

// Preferential attachment: picking a uniform entry from the endpoint list picks a node in proportion to its degree.
const scaleFree = (count: number, random: () => number): IGraphData => {

  const nodes: IGraphNode[] = [],
        links: IGraphLink[] = [],
        seen: Set<string> = new Set(),
        endpoints: string[] = []

  for (let i = 0; i < count; i++) {
    const node = createNode(i, i % 8, random)
    nodes.push(node)

    if (i === 0) { continue }

    const k = Math.min(i, linkCount(random))
    for (let j = 0; j < k; j++) {
      const target = (endpoints.length) ? endpoints[Math.floor(random() * endpoints.length)] : nodes[0].id
      const before = links.length
      addLink(links, seen, node.id, target)
      if (links.length > before) {
        endpoints.push(node.id, target)
      }
    }
  }

  return { nodes, links }
}

const clustered = (count: number, random: () => number): IGraphData => {

  const clusters: number = Math.max(4, Math.round(Math.sqrt(count) / 2)),
        members: string[][] = Array.from({ length: clusters }, () => []),
        nodes: IGraphNode[] = [],
        links: IGraphLink[] = [],
        seen: Set<string> = new Set()

  for (let i = 0; i < count; i++) {
    const cluster = i % clusters
    const node = createNode(i, cluster, random)
    nodes.push(node)

    const peers = members[cluster]
    const k = Math.min(peers.length, linkCount(random))
    for (let j = 0; j < k; j++) {
      addLink(links, seen, node.id, peers[Math.floor(random() * peers.length)])
    }

    if (i >= clusters && random() < 0.05) {
      const other = members[(cluster + 1 + Math.floor(random() * (clusters - 1))) % clusters]
      if (other.length) {
        addLink(links, seen, node.id, other[Math.floor(random() * other.length)])
      }
    }

    peers.push(node.id)
  }

  return { nodes, links }
}

export const createFixture = (kind: FixtureKind, count: number, seed: number): IGraphData => {
  const random = createRandom(seed)
  return (kind === 'clustered') ? clustered(count, random) : scaleFree(count, random)
}

export const createDelta = (base: IGraphData, count: number, seed: number): IGraphData => {

  const random = createRandom(seed + 1),
        nodes: IGraphNode[] = [],
        links: IGraphLink[] = [],
        seen: Set<string> = new Set()

  if (!base.nodes.length) { return { nodes, links } }

  for (let i = 0; i < count; i++) {
    const node = createNode(i, 9, random, 'd')
    nodes.push(node)
    const target = base.nodes[Math.floor(random() * base.nodes.length)].id
    addLink(links, seen, node.id, target)
  }

  return { nodes, links }
}

export const createActivityPicker = (graph: IGraphData, seed: number): (() => IEventData | undefined) => {

  const random = createRandom(seed + 2)
  let next = 0

  return (): IEventData | undefined => {
    if (!graph.links.length) { return undefined }
    const link = graph.links[Math.floor(random() * graph.links.length)]
    const source = typeof link.source === 'object' ? (link.source as { id: string }).id : link.source
    const target = typeof link.target === 'object' ? (link.target as { id: string }).id : link.target
    return { id: 'bench-' + (next++), action: 'bench', category: 'bench', source, target, val: 1 }
  }
}
