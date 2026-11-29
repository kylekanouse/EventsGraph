import { Activity, Link, Node } from '../../../../contract'

export interface AsInfo {
  asn: string
  asnName?: string
  rank?: number
  cone?: number
  org?: string
  country?: string
}

// `relationship` is what the far network is to the near one, as CAIDA AS Rank infers it.
export interface AsLink {
  relationship: 'provider' | 'peer' | 'customer'
  numberPaths?: number
  far: AsInfo
}

export interface RipeNeighbour {
  asn: string
  // RIPEstat's own term (left, right, uncertain); its meaning is not interpreted here.
  position?: string
  power?: number
  v4Peers?: number
  v6Peers?: number
}

export interface RoutingSnapshot {
  focus: AsInfo
  links: AsLink[]
  ripestat: RipeNeighbour[]
  // Networks only RIPEstat named, described by CAIDA.
  named: AsInfo[]
  // For each first-ring network asked about, its own links.
  second: Map<string, AsLink[]>
}

export interface RoutingLimits {
  firstRing: number
  secondPerNetwork: number
  secondRing: number
}

export const DEFAULT_LIMITS: RoutingLimits = { firstRing: 120, secondPerNetwork: 5, secondRing: 60 }

export const TIERS = ['Access', 'Regional', 'Transit', 'Large transit'] as const

// Events Graph's own bands over CAIDA's customer-cone size, not a CAIDA classification.
export const tierOf = (cone: number | undefined): typeof TIERS[number] | undefined => {
  if (cone === undefined) { return undefined }
  if (cone >= 1000) { return 'Large transit' }
  if (cone >= 100) { return 'Transit' }
  if (cone >= 10) { return 'Regional' }
  return 'Access'
}

export const networkId = (asn: string | number): string => `Network:${asn}`

const attrsOf = (info: AsInfo): Record<string, string | number> => {
  const out: Record<string, string | number> = { asn: Number(info.asn) }
  if (info.asnName) { out.name = info.asnName }
  if (info.org) { out.org = info.org }
  if (info.country) { out.country = info.country }
  if (info.rank !== undefined) { out.rank = info.rank }
  if (info.cone !== undefined) { out.cone = info.cone }
  const tier = tierOf(info.cone)
  if (tier) { out.tier = tier }
  return out
}

const nodeOf = (info: AsInfo, extra: Record<string, string | number | boolean>): Node => ({
  id: networkId(info.asn),
  kind: 'Network',
  label: info.asnName ? `${info.asnName} (AS${info.asn})` : `AS${info.asn}`,
  attrs: { ...attrsOf(info), ...extra },
})

// The provider's end first, so a link reads "provides transit to"; peers in AS order.
const linkOf = (near: string, link: AsLink, reportedBy: string): Link => {
  if (link.relationship === 'peer') {
    const [a, b] = [near, link.far.asn].sort((x, y) => Number(x) - Number(y))
    return { source: networkId(a), target: networkId(b), kind: 'peers', attrs: { reportedBy, ...(link.numberPaths !== undefined ? { paths: link.numberPaths } : {}) } }
  }
  const [provider, customer] = link.relationship === 'provider' ? [link.far.asn, near] : [near, link.far.asn]
  return { source: networkId(provider), target: networkId(customer), kind: 'provides', attrs: { reportedBy, ...(link.numberPaths !== undefined ? { paths: link.numberPaths } : {}) } }
}

const byPaths = (a: AsLink, b: AsLink): number => (b.numberPaths ?? 0) - (a.numberPaths ?? 0)

/**
 * routingGraph
 *
 * @description The routing world around one focus network: its neighbours as CAIDA AS Rank infers them (provider,
 *              peer, customer) and as RIPEstat sees them, each attributed, plus the busiest customers of its
 *              customers as a second ring. Bounded by the limits. `hops` is the distance from the focus in this
 *              graph, not in the Internet.
 */

export const routingGraph = (snapshot: RoutingSnapshot, limits: RoutingLimits = DEFAULT_LIMITS): { nodes: Node[], links: Link[] } => {
  const focus = snapshot.focus.asn
  const ripe = new Map(snapshot.ripestat.map((n) => [n.asn, n]))
  const named = new Map(snapshot.named.map((info) => [info.asn, info]))
  const nodes = new Map<string, Node>()
  const links = new Map<string, Link>()
  const addLink = (link: Link): void => { links.set(`${link.source}>${link.target}`, link) }

  nodes.set(focus, nodeOf(snapshot.focus, { hops: 0, relation: 'focus', reportedBy: 'CAIDA', focus: true }))

  const first = [...snapshot.links].sort(byPaths).slice(0, limits.firstRing)
  first.forEach((link) => {
    const seen = ripe.get(link.far.asn)
    nodes.set(link.far.asn, nodeOf(link.far, {
      hops: 1, relation: link.relationship, reportedBy: seen ? 'CAIDA + RIPEstat' : 'CAIDA',
      ...(seen?.power !== undefined ? { ripestatPower: seen.power } : {}),
      ...(seen?.position ? { ripestatPosition: seen.position } : {}),
    }))
    addLink(linkOf(focus, link, seen ? 'CAIDA + RIPEstat' : 'CAIDA'))
  })

  const ripeOnly = snapshot.ripestat.filter((n) => n.asn !== focus && !nodes.has(n.asn)).sort((a, b) => (b.power ?? 0) - (a.power ?? 0))
  ripeOnly.slice(0, Math.max(0, limits.firstRing - first.length)).forEach((n) => {
    const info = named.get(n.asn) ?? { asn: n.asn }
    nodes.set(n.asn, nodeOf(info, { hops: 1, relation: 'adjacent', reportedBy: 'RIPEstat', ...(n.power !== undefined ? { ripestatPower: n.power } : {}), ...(n.position ? { ripestatPosition: n.position } : {}) }))
    addLink({ source: networkId(focus), target: networkId(n.asn), kind: 'adjacent', attrs: { reportedBy: 'RIPEstat' } })
  })

  let added = 0
  snapshot.second.forEach((farLinks, near) => {
    if (!nodes.has(near)) { return }
    farLinks.filter((link) => link.relationship === 'customer').sort(byPaths).slice(0, limits.secondPerNetwork).forEach((link) => {
      if (link.far.asn === focus) { return }
      if (!nodes.has(link.far.asn)) {
        if (added >= limits.secondRing) { return }
        added++
        nodes.set(link.far.asn, nodeOf(link.far, { hops: 2, relation: 'indirect', reportedBy: 'CAIDA' }))
      }
      addLink(linkOf(near, link, 'CAIDA'))
    })
  })

  return { nodes: [...nodes.values()], links: [...links.values()] }
}

// Which first-ring networks to ask about their own customers: the customers with the most paths.
export const secondRingCandidates = (links: AsLink[], count: number): string[] =>
  links.filter((link) => link.relationship === 'customer').sort(byPaths).slice(0, count).map((link) => link.far.asn)

export interface RouteUpdate {
  at: number
  peer?: string
  path: string[]
  announced: number
  withdrawn: number
}

const BUCKET_MS: number = 60_000

/**
 * RouteWindow
 *
 * @description Routing updates gathered between draws: per network, how many updates carried it in the last
 *              window of minutes, and a bounded sample of trails. A trail marks each hop of the path, from the
 *              origin towards the peer that heard it, that is a link in the graph; it travels the link's own
 *              direction, since an activity must name a link as the graph holds it.
 */

export class RouteWindow {

  private _buckets: Map<string, Map<number, number>> = new Map()

  private _pending: RouteUpdate[] = []

  private _last: Map<string, number> = new Map()

  private _seq: number = 0

  constructor(private _windowMs: number = 15 * 60_000, private _maxTrails: number = 12) {}

  add(update: RouteUpdate): void {
    const bucket = Math.floor(update.at / BUCKET_MS)
    new Set(update.path).forEach((asn) => {
      const counts = this._buckets.get(asn) ?? new Map<number, number>()
      counts.set(bucket, (counts.get(bucket) ?? 0) + 1)
      this._buckets.set(asn, counts)
      this._last.set(asn, update.at)
    })
    this._pending.push(update)
  }

  count(asn: string, now: number): number {
    const oldest = Math.floor((now - this._windowMs) / BUCKET_MS)
    const counts = this._buckets.get(asn)
    if (!counts) { return 0 }
    let total = 0
    counts.forEach((n, bucket) => { if (bucket > oldest) { total += n } else { counts.delete(bucket) } })
    return total
  }

  lastSeen(asn: string): number | undefined { return this._last.get(asn) }

  // The networks whose counts may have changed, and the trails to draw, since the last take.
  take(inGraph: (asn: string) => boolean, linkBetween: (a: string, b: string) => [string, string] | undefined, now: number): { touched: string[], activities: Activity[] } {
    const pending = this._pending
    this._pending = []
    const touched = new Set<string>()
    const activities: Activity[] = []
    pending.forEach((update) => {
      update.path.forEach((asn) => { if (inGraph(asn)) { touched.add(asn) } })
      const kind = update.withdrawn > 0 && update.announced === 0 ? 'RouteWithdrawn' : 'RouteAnnounced'
      if (kind === 'RouteWithdrawn' && update.peer && inGraph(update.peer) && activities.length < this._maxTrails) {
        activities.push({ id: `route-${++this._seq}`, at: new Date(update.at).toISOString(), kind, node: networkId(update.peer), attrs: { prefixes: update.withdrawn } })
      }
      for (let i = update.path.length - 1; i > 0 && activities.length < this._maxTrails; i--) {
        const link = linkBetween(update.path[i], update.path[i - 1])
        if (!link) { continue }
        activities.push({ id: `route-${++this._seq}`, at: new Date(update.at).toISOString(), kind, source: link[0], target: link[1], attrs: { prefixes: update.announced } })
      }
    })
    this._buckets.forEach((_counts, asn) => { if (this.count(asn, now) === 0) { this._buckets.delete(asn) } })
    return { touched: [...touched], activities }
  }
}

// A RIS Live message's path, flattened (an AS_SET is a list inside the path) and without repeats from prepending.
export const pathOf = (raw: unknown): string[] => {
  if (!Array.isArray(raw)) { return [] }
  const flat = raw.flat().filter((v) => typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v))).map(String)
  return flat.filter((asn, i) => i === 0 || asn !== flat[i - 1])
}
