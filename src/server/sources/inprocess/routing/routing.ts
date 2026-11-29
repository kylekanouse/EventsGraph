import { ActionResult, EncodingProfile, Link, ManifestContext, Node, Payload } from '../../../../contract'
import { diffGraphs, isEmptyDelta } from '../../../../compose/translate/graph'
import { Close, OracleAdapter, PayloadSink } from '../../OracleAdapter'
import { defineOracle } from '../defineOracle'
import { FetchLike, OpenSocket, RisState, isAsn, loadRouting, risLive } from './routingClients'
import { DEFAULT_LIMITS, RouteWindow, RoutingLimits, TIERS, networkId, routingGraph } from './routingGraph'

export const DEFAULT_FOCUS: string = '20965'

const REFRESH_MS: number = 15 * 60_000

const DRAW_MS: number = 5_000

const WINDOW_MINUTES: number = 15

type Graph = { nodes: Node[], links: Link[] }

type SourceId = 'caida' | 'ripestat' | 'rislive'

interface Health { status: 'connecting' | 'live' | 'failed', error?: string, received: number }

const SOURCES: Record<SourceId, string> = { caida: 'CAIDA AS Rank', ripestat: 'RIPEstat', rislive: 'RIS Live' }

const CREDITS: string[] = [
  'Routing: CAIDA AS Rank (inferred relationships; cite per CAIDA terms)',
  'Routing: RIPEstat, RIPE NCC',
  'Routing updates: RIS Live, RIPE NCC',
]

export interface RoutingDeps {
  fetch: FetchLike
  open: OpenSocket
  now: () => number
  focus?: string
  limits?: RoutingLimits
}

/**
 * RoutingHub
 *
 * @description One routing world for every viewer of the context: loaded when the first viewer opens it and
 *              refreshed every 15 minutes while anyone watches, with RIS Live updates windowed into per-network
 *              counts and drawn as trails every few seconds. Stops calling out when the last viewer leaves.
 */

class RoutingHub {

  private _sinks: Map<PayloadSink, { fresh: boolean }> = new Map()

  private _base: Graph | undefined

  private _shown: Graph | undefined

  private _window: RouteWindow = new RouteWindow(WINDOW_MINUTES * 60_000)

  private _health: Record<SourceId, Health> = this._initialHealth()

  private _stops: Array<() => void> = []

  private _generation: number = 0

  constructor(private _deps: RoutingDeps, private _focus: string) {}

  private _initialHealth(): Record<SourceId, Health> {
    return { caida: { status: 'connecting', received: 0 }, ripestat: { status: 'connecting', received: 0 }, rislive: { status: 'connecting', received: 0 } }
  }

  subscribe(sink: PayloadSink): Close {
    this._sinks.set(sink, { fresh: true })
    if (this._sinks.size === 1) { this._start() } else if (this._shown) { this._publish() }
    return () => {
      this._sinks.delete(sink)
      if (!this._sinks.size) { this._stop() }
    }
  }

  private _start(): void {
    const generation = ++this._generation
    void this._refresh(generation)
    const refresh = setInterval(() => { void this._refresh(generation) }, REFRESH_MS)
    const draw = setInterval(() => this._draw(), DRAW_MS)
    const closeRis = risLive(this._deps.open, this._focus, (update) => {
      this._health.rislive.received++
      this._window.add(update)
    }, (state: RisState) => {
      this._health.rislive = { ...this._health.rislive, status: state.status, ...(state.error ? { error: state.error } : { error: undefined }) }
    }, this._deps.now)
    this._stops = [() => clearInterval(refresh), () => clearInterval(draw), closeRis]
  }

  private _stop(): void {
    this._generation++
    this._stops.forEach((stop) => stop())
    this._stops = []
    this._base = undefined
    this._shown = undefined
    this._window = new RouteWindow(WINDOW_MINUTES * 60_000)
    this._health = this._initialHealth()
  }

  private async _refresh(generation: number): Promise<void> {
    let loaded
    try {
      loaded = await loadRouting(this._deps.fetch, this._focus)
    } catch (err) {
      loaded = { caida: { ok: false as const, error: (err as Error).message }, ripestat: { ok: false as const, error: (err as Error).message } }
    }
    if (generation !== this._generation) { return }
    ;(['caida', 'ripestat'] as const).forEach((id) => {
      const result = loaded[id]
      this._health[id] = result.ok ? { status: 'live', received: this._health[id].received + 1 } : { status: 'failed', error: result.error, received: this._health[id].received }
    })
    if ('snapshot' in loaded && loaded.snapshot) { this._base = routingGraph(loaded.snapshot, this._deps.limits ?? DEFAULT_LIMITS) }
    this._base ??= { nodes: [], links: [] }
    this._publish()
  }

  private _draw(): void {
    if (!this._base) { return }
    const inGraph = new Set(this._base.nodes.map((node) => String(node.attrs?.asn ?? '')))
    const links = new Set(this._base.links.map((link) => `${link.source}>${link.target}`))
    const linkBetween = (a: string, b: string): [string, string] | undefined => {
      const [x, y] = [networkId(a), networkId(b)]
      return links.has(`${x}>${y}`) ? [x, y] : links.has(`${y}>${x}`) ? [y, x] : undefined
    }
    const { activities } = this._window.take((asn) => inGraph.has(asn), linkBetween, this._deps.now())
    this._publish()
    activities.forEach((activity) => this._sinks.forEach((_state, sink) => sink({ type: 'activity', activity } satisfies Payload)))
  }

  private _current(): Graph {
    const now = this._deps.now()
    const nodes = (this._base?.nodes ?? []).map((node): Node => {
      const asn = String(node.attrs?.asn ?? '')
      const updates = this._window.count(asn, now), last = this._window.lastSeen(asn)
      return updates || last ? { ...node, attrs: { ...node.attrs, updates, ...(last ? { lastUpdate: new Date(last).toISOString() } : {}) } } : node
    })
    const health = (Object.keys(SOURCES) as SourceId[]).map((id): Node => ({
      id: `Source:${id}`, kind: 'Source', label: SOURCES[id],
      attrs: { status: this._health[id].status, received: this._health[id].received, ...(this._health[id].error ? { lastError: this._health[id].error as string } : {}) },
    }))
    return { nodes: [...nodes, ...health], links: this._base?.links ?? [] }
  }

  private _publish(): void {
    if (!this._base) { return }
    const next = this._current()
    const delta = this._shown ? diffGraphs(this._shown, next) : undefined
    this._sinks.forEach((state, sink) => {
      if (state.fresh) {
        state.fresh = false
        sink({ type: 'snapshot', graph: next } satisfies Payload)
      } else if (delta && !isEmptyDelta(delta)) {
        sink({ type: 'delta', delta } satisfies Payload)
      }
    })
    this._shown = next
  }
}

const tierOrder: string[] = [...TIERS]

const NETWORK_LAYERS = [
  { id: 'type:Network', attribution: CREDITS },
  { id: 'type:Source', visible: false },
  { id: 'relation:provides', label: 'Provides transit to' },
  { id: 'relation:peers', label: 'Peers with' },
  { id: 'relation:adjacent', label: 'Adjacent (RIPEstat only)' },
]

const views = (focus: string): ManifestContext['views'] => [{
  id: 'tiers',
  label: 'Tiers',
  space: { system: 'cartesian', y: { property: 'tier', scale: 'ordinal', order: tierOrder, range: [-120, 120], constraint: 'pin', label: 'Tier (customer cone)' } },
  scale: { metres: 1.2, height: 1.1 },
  home: { desktop: { position: [0, 230, 560], target: [0, -10, 0] } },
  unplaced: 'free',
  foundation: [{
    id: 'tiers', label: 'Tier floors', hint: 'by CAIDA customer-cone size', primitive: 'bands',
    generate: { axis: 'y', values: tierOrder, labels: tierOrder.map((tier) => tier.toUpperCase()) }, style: { color: '#6e7681', opacity: 0.45 },
  }],
  layers: [
    ...NETWORK_LAYERS,
    { id: 'countries', label: 'Country hulls', hint: 'networks registered in the same country', band: 'derived', derive: 'hull', group: 'country', select: { type: 'Network' }, style: { opacity: 0.5 } },
  ],
  navigation: { desktop: 'orbit', headset: 'grab' },
}, {
  id: 'rings',
  label: 'Rings',
  space: { system: 'polar', radius: { property: 'hops', scale: 'ordinal', order: ['0', '1', '2'], range: [0, 220], constraint: 'pin', label: `Hops from AS${focus}` } },
  scale: { metres: 1.2, height: 1.0 },
  unplaced: 'free',
  foundation: [{
    id: 'hops', label: 'Hop rings', hint: 'direct and two hops', primitive: 'shells',
    generate: { axis: 'radius', values: ['1', '2'], labels: ['direct', 'two hops'] }, style: { color: '#58a6ff', opacity: 0.4 },
  }],
  layers: [
    ...NETWORK_LAYERS,
    { id: 'tierHulls', label: 'Tier hulls', band: 'derived', derive: 'hull', group: 'tier', select: { type: 'Network' }, style: { opacity: 0.35 }, visible: false },
    { id: 'countries', label: 'Country hulls', band: 'derived', derive: 'hull', group: 'country', select: { type: 'Network' }, style: { opacity: 0.45 } },
  ],
  navigation: { desktop: 'orbit', headset: 'grab' },
}]

const encoding: EncodingProfile = {
  nodes: [
    {
      match: { kind: 'Network' },
      color: {
        from: 'attrs.relation',
        map: { focus: '#f0f6fc', provider: '#bc8cff', peer: '#58a6ff', customer: '#3fb950', adjacent: '#8b949e', indirect: '#2a7d3d' },
        default: '#8b949e',
        labels: { focus: 'Focus network', provider: 'Its providers', peer: 'Its peers', customer: 'Its customers', adjacent: 'Adjacent (RIPEstat only)', indirect: 'Customers of its customers' },
      },
      size: { from: 'attrs.cone', scale: 'log', domain: [1, 20000], range: [3, 16] },
      emphasis: { from: 'attrs.cone', scale: 'log', domain: [1, 20000], range: [0.3, 4] },
      charge: -60,
    },
    { match: { kind: 'Source' }, color: '#f0f6fc', size: 5, charge: -100 },
  ],
  links: [
    { match: { kind: 'provides' }, color: '#2f81f7', distance: 100 },
    { match: { kind: 'peers' }, color: '#6e7681', distance: 100 },
    { match: { kind: 'adjacent' }, color: '#30363d', distance: 60 },
  ],
  activities: [
    { match: { kind: 'RouteAnnounced' }, particle: { color: '#e3b341', width: 2, speed: 0.02 } },
    { match: { kind: 'RouteWithdrawn' }, pulse: { color: '#ff7b72', scale: 2.5, decayMs: 2500 } },
  ],
}

const text = (value: unknown): string | number | boolean | undefined =>
  typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? value : undefined

const describe = async (target: Node | Link | undefined): Promise<ActionResult> => {
  const node = target as Node | undefined
  const a = node?.attrs ?? {}
  const field = (label: string, value: unknown) => text(value) === undefined ? [] : [{ label, value: text(value) as string | number | boolean }]
  const ripestat = a.ripestatPower !== undefined || a.ripestatPosition !== undefined
  return {
    type: 'details',
    details: {
      sections: [
        { title: 'Network', fields: [...field('AS number', a.asn), ...field('Name', a.name), ...field('Organisation', a.org), ...field('Country', a.country)] },
        {
          title: 'What CAIDA AS Rank said',
          fields: [
            ...field('Rank', a.rank), ...field('Customer cone, networks', a.cone), ...field('To the focus network', a.relation),
            { label: 'Basis', value: 'inferred from public routing data; not real time' },
          ],
        },
        {
          title: 'What RIPEstat said',
          fields: ripestat
            ? [...field('Power', a.ripestatPower), ...field('Position (RIPEstat\'s term)', a.ripestatPosition)]
            : [{ label: 'Neighbour of the focus', value: a.hops === 1 ? 'not reported by RIPEstat' : 'not asked: not a direct neighbour' }],
        },
        { title: 'Routing updates (RIS Live)', fields: [{ label: `Updates, last ${WINDOW_MINUTES} min`, value: text(a.updates) ?? 0 }, ...field('Last update', a.lastUpdate)] },
        { title: 'How it was placed', fields: [...field('Tier', a.tier), { label: 'Tier basis', value: 'Events Graph bands over customer-cone size: 1000+, 100+, 10+, fewer' }, ...field('Hops from the focus', a.hops)] },
      ],
    },
  }
}

/**
 * createRouting
 *
 * @description The Internet routing around one focus network, chosen by the operator (`EVENTSGRAPH_ROUTING_FOCUS`,
 *              an AS number): relationships and customer cones from CAIDA AS Rank, neighbours from RIPEstat, and
 *              live route announcements from RIS Live, shown as tiers or as hop rings.
 */

export const createRouting = (deps: RoutingDeps): OracleAdapter => {
  const focus = deps.focus && isAsn(deps.focus) ? deps.focus : DEFAULT_FOCUS
  const hub = new RoutingHub(deps, focus)
  return defineOracle({
    id: 'routing',
    label: 'Internet routing',
    description: `Networks around AS${focus}: relationships and customer cones from CAIDA AS Rank, neighbours from RIPEstat, live route announcements from RIS Live. Called while a viewer has it open. Data: CAIDA AS Rank (cite per CAIDA terms); RIPEstat and RIS Live, RIPE NCC.`,
    contexts: [{
      id: 'routing-live',
      label: `Around AS${focus}`,
      streamable: true,
      encoding,
      fields: {
        node: [
          { key: 'asn', label: 'AS number', type: 'number', role: 'identifier' },
          { key: 'name', label: 'Name' },
          { key: 'org', label: 'Organisation', role: 'group' },
          { key: 'country', label: 'Country', role: 'group' },
          { key: 'rank', label: 'CAIDA rank', type: 'number' },
          { key: 'cone', label: 'Customer cone, networks', type: 'number', role: 'primary' },
          { key: 'tier', label: 'Tier', role: 'position' },
          { key: 'hops', label: 'Hops from the focus', type: 'number', role: 'position' },
          { key: 'relation', label: 'To the focus network' },
          { key: 'reportedBy', label: 'Reported by' },
          { key: 'ripestatPower', label: 'Power (RIPEstat)', type: 'number' },
          { key: 'ripestatPosition', label: 'Position (RIPEstat)' },
          { key: 'updates', label: `Updates, last ${WINDOW_MINUTES} min`, type: 'number' },
          { key: 'lastUpdate', label: 'Last update', type: 'time' },
          { key: 'focus', label: 'Focus network', type: 'boolean', role: 'hidden' },
          { key: 'status', label: 'Status', role: 'health', health: { live: 'ok', connecting: 'warning', failed: 'critical' } },
          { key: 'received', label: 'Answers received', type: 'number' },
          { key: 'lastError', label: 'Last error' },
        ],
        link: [{ key: 'reportedBy', label: 'Reported by' }, { key: 'paths', label: 'Paths (CAIDA)', type: 'number' }],
        activity: [{ key: 'prefixes', label: 'Prefixes', type: 'number' }],
      },
      kinds: {
        node: [{ kind: 'Network', label: 'Network', plural: 'Networks' }, { kind: 'Source', label: 'Source', hidden: true }],
        link: [
          { kind: 'provides', label: 'provides transit to', inverseLabel: 'buys transit from' },
          { kind: 'peers', label: 'peers with', inverseLabel: 'peers with' },
          { kind: 'adjacent', label: 'adjacent to (RIPEstat)', inverseLabel: 'adjacent to (RIPEstat)' },
        ],
        activity: [{ kind: 'RouteAnnounced', label: 'Route announced' }, { kind: 'RouteWithdrawn', label: 'Route withdrawn' }],
      },
      views: views(focus),
      actions: [
        { action: { id: 'describe', label: 'Details', target: 'node', match: { kind: 'Network' }, effect: 'read', result: 'details' }, run: describe },
        { action: { id: 'openRipestat', label: 'Open at RIPEstat', target: 'node', match: { kind: 'Network' }, effect: 'navigate', url: 'https://stat.ripe.net/resource/AS{attrs.asn}' } },
        { action: { id: 'openAsRank', label: 'Open at CAIDA AS Rank', target: 'node', match: { kind: 'Network' }, effect: 'navigate', url: 'https://asrank.caida.org/asns?asn={attrs.asn}' } },
      ],
      open: (_params, sink) => hub.subscribe(sink),
    }],
  })
}

export const routing = (): OracleAdapter => createRouting({
  fetch: (url, init) => fetch(url, init),
  open: (url) => new WebSocket(url) as unknown as ReturnType<OpenSocket>,
  now: () => Date.now(),
  focus: process.env.EVENTSGRAPH_ROUTING_FOCUS,
})
