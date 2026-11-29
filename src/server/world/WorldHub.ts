import { Activity, DetailsDocument, DetailsSection, EntityType, Link, Node, Payload, Resolver, ServiceResolver } from '../../contract'
import World, { Contribution, EntityFact, MergedEntity, Props } from '../../compose/World'
import { deliverable } from '../../compose/IdentityTable'
import { mergeRulesOf } from '../../compose/ontology'
import { compile } from '../../compose/translate/expression'
import { diffGraphs, isEmptyDelta } from '../../compose/translate/graph'
import { CompiledProjection, Projection, compileProjection } from '../../compose/translate/project'
import { Answer, Match, Resolution, resolve, toAsk } from '../../compose/translate/resolve'
import { Occurrence } from '../../compose/translate/translate'
import { logger } from '../platform/logger'

export type Graph = { nodes: Node[], links: Link[] }

export type Sink = (payload: Payload) => void

export type Fetch = (url: string, init: { headers: Record<string, string>, signal: AbortSignal }) => Promise<{ ok: boolean, status: number, json(): Promise<unknown> }>

export interface SourceHealth {
  status: 'opening' | 'live' | 'failed' | 'disconnected' | 'ended'
  received: number
  lastAt?: number
  error?: string
}

export interface WorldHubOptions {
  // For logs and activity ids.
  id: string
  // Every source that may contribute, in precedence order: the first's values win where sources differ.
  sources: string[]
  resolvers: Resolver[]
  types: EntityType[]
  announce: Array<{ added: string, occurrence: string }>
  projection: Projection
  endpoints: Record<string, string>
  fetch: Fetch
  now: () => number
  // Whether every source has delivered once; only what appears after that is announced.
  ready: () => boolean
  // At most this many entities are shown; the longest known go first, and how many each source lost is reported.
  cap?: number
  // A node per source saying how it is doing, of this kind and with this label.
  health?: { kind: string, label: (source: string) => string }
  decorate?: (graph: Graph, world: World, now: number) => Graph
}

interface Viewer {
  sink: Sink
  overlay?: { world: World, contributions: Map<string, Contribution>, graph: Graph }
}

const MAX_LOOKUPS_IN_FLIGHT: number = 2

const RETRY_LOOKUP_MS: number = 60000

export const OVERLAY_PREFIX: string = 'overlay:'

const slot = (fact: { type: string, key: string }): string => `${fact.type}\u0000${fact.key}`

const ids = (graph: Graph): Set<string> => new Set(graph.nodes.map((node) => node.id))

const fieldValue = (value: unknown): string | number | boolean => typeof value === 'number' || typeof value === 'boolean' ? value : String(value).slice(0, 2000)

const fetchJson = async (fetch: Fetch, url: string, timeoutMs: number): Promise<unknown> => {
  const response = await fetch(url, { headers: { 'User-Agent': 'events-graph', Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) { throw Object.assign(new Error(`${new URL(url).host} answered ${response.status}`), { status: response.status }) }
  return response.json()
}

/**
 * WorldHub
 *
 * @description One shared World over named sources, and what its viewers receive from it. Each source's
 *              contribution replaces its last; resolvers say which sources' entities are one, a matching service is
 *              asked in the background, and the World keeps ids stable. Every viewer gets the same projection,
 *              except one with an overlay: facts only they asked for, merged in a World of their own over the shared
 *              one and gone when their feed closes. Changes go out as deltas carrying identity events, then
 *              occurrences and announcements as activities.
 */

export default class WorldHub {

  private _options: WorldHubOptions

  private _projection: CompiledProjection

  private _services: Array<{ resolver: ServiceResolver, key: (json: unknown) => unknown, misfit?: (json: unknown) => unknown }>

  private _world: World

  private _graph: Graph = { nodes: [], links: [] }

  private _contributions: Map<string, Contribution> = new Map()

  private _health: Map<string, SourceHealth> = new Map()

  private _viewers: Map<string, Viewer> = new Map()

  private _pending: Array<{ occurrence: Occurrence, viewer?: string }> = []

  private _answers: Map<string, Answer> = new Map()

  private _asked: Set<string> = new Set()

  private _inFlight: number = 0

  private _firstSeen: Map<string, number> = new Map()

  private _seen: number = 0

  private _resolution: Resolution = { groups: new Map(), matches: new Map() }

  private _activities: number = 0

  private _settled: boolean = false

  constructor(options: WorldHubOptions) {
    this._options = options
    this._projection = compileProjection(options.projection)
    this._services = options.resolvers.flatMap((resolver) => resolver.kind === 'service'
      ? [{ resolver, key: compile(resolver.answer.key), ...(resolver.answer.misfit ? { misfit: compile(resolver.answer.misfit) } : {}) }] : [])
    this._world = this._newWorld()
  }

  private _newWorld(sources: string[] = this._options.sources): World { return new World(mergeRulesOf(this._options.types, sources)) }

  get viewers(): number { return this._viewers.size }

  graph(viewer?: string): Graph { return (viewer ? this._viewers.get(viewer)?.overlay?.graph : undefined) ?? this._graph }

  subscribe(key: string, sink: Sink): () => void {
    this._viewers.set(key, { sink })
    sink({ type: 'snapshot', graph: this._graph, at: new Date(this._options.now()).toISOString() })
    return () => { this._viewers.delete(key) }
  }

  set(source: string, contribution: Contribution): void { this._contributions.set(source, contribution) }

  retract(source: string): void { this._contributions.delete(source) }

  occur(occurrences: ReadonlyArray<Occurrence>, viewer?: string): void { occurrences.forEach((occurrence) => this._pending.push({ occurrence, ...(viewer ? { viewer } : {}) })) }

  setHealth(source: string, health: SourceHealth): void { this._health.set(source, health) }

  health(source: string): SourceHealth | undefined { return this._health.get(source) }

  // Adds to what one viewer alone sees, from a source, on top of what they already asked for.
  addToOverlay(viewer: string, source: string, contribution: Contribution): void {
    const entry = this._viewers.get(viewer)
    if (!entry) { return }
    entry.overlay ??= { world: new World(mergeRulesOf(this._options.types, this._overlaySources()), this._world.identity.clone()), contributions: new Map(), graph: this._graph }
    const before = entry.overlay.contributions.get(OVERLAY_PREFIX + source) ?? { entities: [], relations: [] }
    entry.overlay.contributions.set(OVERLAY_PREFIX + source, { entities: [...before.entities, ...contribution.entities], relations: [...before.relations, ...contribution.relations] })
  }

  private _overlaySources(): string[] { return [...this._options.sources, ...this._options.sources.map((source) => OVERLAY_PREFIX + source)] }

  // Forgets everything but the matching service's answers, which stay true.
  reset(): void {
    this._contributions.clear()
    this._health.clear()
    this._pending = []
    this._world = this._newWorld()
    this._graph = { nodes: [], links: [] }
    this._firstSeen.clear()
    this._settled = false
  }

  entity(id: string, viewer?: string): MergedEntity | undefined {
    const world = (viewer ? this._viewers.get(viewer)?.overlay?.world : undefined) ?? this._world
    return world.entity(id)
  }

  private _byInput(contributions: ReadonlyMap<string, Contribution>): Map<string, EntityFact[]> {
    const out = new Map<string, EntityFact[]>()
    contributions.forEach((contribution, source) => {
      const input = source.startsWith(OVERLAY_PREFIX) ? source.slice(OVERLAY_PREFIX.length) : source
      out.set(input, [...(out.get(input) ?? []), ...contribution.entities])
    })
    return out
  }

  private _fill(world: World, contributions: ReadonlyMap<string, Contribution>, sources: string[]): Resolution {
    sources.forEach((source) => {
      const contribution = contributions.get(source)
      if (contribution) { world.set(source, contribution, this._health.get(source)?.lastAt) } else { world.retract(source) }
    })
    const resolution = resolve(this._byInput(contributions), this._options.resolvers, this._answers)
    new Set(this._options.resolvers.filter((r) => r.kind !== 'mapping').map((r) => r.type)).forEach((type) => world.identify(type, resolution.groups.get(type) ?? []))
    return resolution
  }

  private _project(world: World, now: number): Graph {
    let graph = this._projection.graph(world)
    graph.nodes.forEach((node) => { if (!this._firstSeen.has(node.id)) { this._firstSeen.set(node.id, ++this._seen) } })
    const evicted = new Map<string, number>()
    const cap = this._options.cap
    if (cap !== undefined && graph.nodes.length > cap) {
      const kept = new Set([...graph.nodes].sort((a, b) => (this._firstSeen.get(b.id) ?? 0) - (this._firstSeen.get(a.id) ?? 0)).slice(0, cap).map((node) => node.id))
      graph.nodes.filter((node) => !kept.has(node.id)).forEach((node) => world.entity(node.id)?.sources.forEach((source) => evicted.set(source, (evicted.get(source) ?? 0) + 1)))
      graph = { nodes: graph.nodes.filter((node) => kept.has(node.id)), links: graph.links.filter((link) => kept.has(link.source) && kept.has(link.target)) }
    }
    if (this._options.decorate) { graph = this._options.decorate(graph, world, now) }
    const health = this._options.health
    if (health) {
      graph = { ...graph, nodes: [...graph.nodes, ...this._options.sources.map((source): Node => {
        const h = this._health.get(source) ?? { status: 'opening', received: 0 }
        const attrs: Props = { status: h.status, received: h.received, ...(h.lastAt !== undefined ? { lastPayloadAt: new Date(h.lastAt).toISOString() } : {}), ...(h.error ? { error: h.error.slice(0, 500) } : {}), ...(evicted.get(source) ? { evicted: evicted.get(source) as number } : {}) }
        return { id: `${health.kind}:${source}`, kind: health.kind, label: health.label(source), attrs }
      })] }
    }
    return graph
  }

  refresh(): void {
    const now = this._options.now()
    this._resolution = this._fill(this._world, this._contributions, this._options.sources)
    const events = this._world.takeEvents()
    const previous = this._graph
    const next = this._project(this._world, now)
    this._graph = next
    const delta = diffGraphs(previous, next)
    const shared = [...this._viewers.values()].filter((viewer) => !viewer.overlay)
    if (!isEmptyDelta(delta)) {
      const identity = deliverable(events, ids(previous), ids(next))
      const payload: Payload = { type: 'delta', delta, ...(identity.length ? { identity } : {}), at: new Date(now).toISOString() }
      shared.forEach((viewer) => viewer.sink(payload))
    }

    this._viewers.forEach((viewer) => {
      const overlay = viewer.overlay
      if (!overlay) { return }
      const contributions = new Map([...this._contributions, ...overlay.contributions])
      this._fill(overlay.world, contributions, this._overlaySources())
      const before = overlay.graph, after = this._project(overlay.world, now)
      overlay.graph = after
      const changes = diffGraphs(before, after)
      if (isEmptyDelta(changes)) { return }
      const identity = deliverable(overlay.world.takeEvents(), ids(before), ids(after))
      viewer.sink({ type: 'delta', delta: changes, ...(identity.length ? { identity } : {}), at: new Date(now).toISOString() })
    })

    // The first world every source has filled is the starting point; only what appears after it is announced.
    if (this._settled) { this._announce(previous, next, now) }
    this._settled = this._options.ready()
    const pending = this._pending
    this._pending = []
    pending.forEach(({ occurrence, viewer }) => {
      const targets = viewer ? [this._viewers.get(viewer)].filter((v): v is Viewer => !!v) : [...this._viewers.values()]
      targets.forEach((target) => {
        const activity = this._projection.activity(target.overlay?.world ?? this._world, occurrence, this._activityId(), now)
        if (activity) { target.sink({ type: 'activity', activity }) }
      })
    })
    this._askServices()
  }

  private _announce(previous: Graph, next: Graph, now: number): void {
    if (!this._options.announce.length) { return }
    const before = ids(previous)
    next.nodes.filter((node) => !before.has(node.id)).forEach((node) => this._options.announce.filter((rule) => rule.added === node.kind).forEach((rule) => {
      const activity: Activity = { id: this._activityId(), kind: rule.occurrence, at: new Date(now).toISOString(), node: node.id, ...(node.label ? { label: node.label } : {}) }
      this._viewers.forEach((viewer) => viewer.sink({ type: 'activity', activity }))
    }))
  }

  private _activityId(): string { return `${this._options.id}-${++this._activities}` }

  private _askServices(): void {
    const byInput = this._byInput(this._contributions)
    this._services.forEach((service) => {
      const { resolver } = service
      toAsk(byInput, resolver, this._asked).forEach((fact) => {
        if (this._inFlight >= MAX_LOOKUPS_IN_FLIGHT) { return }
        const sent = resolver.send ? fact.props[resolver.send] : fact.key
        if (sent === undefined) { return }
        const key = slot(fact)
        this._asked.add(key)
        this._inFlight++
        const url = this._options.endpoints[resolver.endpoint].replace(/\{value\}/g, encodeURIComponent(String(sent)))
        fetchJson(this._options.fetch, url, 10000)
          .then((json) => {
            const counterpart = service.key(json), misfit = service.misfit?.(json)
            this._answers.set(key, { key: typeof counterpart === 'string' || typeof counterpart === 'number' ? String(counterpart) : null, ...(typeof misfit === 'number' ? { misfit } : {}) })
          }, (err: Error & { status?: number }) => {
            if (err.status !== undefined && resolver.none?.includes(err.status)) { this._answers.set(key, { key: null }); return }
            setTimeout(() => this._asked.delete(key), RETRY_LOOKUP_MS).unref?.()
            logger.warn({ world: this._options.id, resolver: resolver.endpoint, err: err.message }, 'world: lookup failed')
          })
          .finally(() => {
            this._inFlight--
            if (this._viewers.size) { this.refresh() }
          })
      })
    })
  }

  /**
   * describe
   *
   * @description An entity with attribution: the values shown, what each source said, where they disagree, and
   *              how its sources' reports were matched.
   */

  describe(id: string, label: (source: string) => string, viewer?: string): DetailsDocument {
    const entity = this.entity(id, viewer)
    if (!entity) { return { sections: [{ title: 'Not in the world', fields: [{ label: 'Id', value: id }] }] } }
    const fields = (props: Props) => Object.entries(props).slice(0, 50).map(([key, value]) => ({ label: key.slice(0, 200) || '?', value: fieldValue(value) }))
    const sourceOf = (source: string): string => source.startsWith(OVERLAY_PREFIX) ? `${label(source.slice(OVERLAY_PREFIX.length))} (asked by you)` : label(source)
    const sections: DetailsSection[] = [
      { title: entity.type.slice(0, 200) || 'Entity', fields: [{ label: 'Reported by', value: entity.sources.map(sourceOf).join(', ') || 'no source' }, ...fields(entity.props)].slice(0, 50) },
      ...entity.sources.slice(0, 8).map((source): DetailsSection => ({ title: `What ${sourceOf(source)} said`.slice(0, 200), fields: fields(entity.bySource[source] ?? {}) })),
    ]
    if (entity.conflicts.length) {
      sections.push({ title: 'Where sources disagree', table: { columns: ['Property', ...entity.sources.slice(0, 19).map(sourceOf)], rows: entity.conflicts.slice(0, 200).map((c) => [c.property, ...entity.sources.slice(0, 19).map((s) => c.values[s] === undefined ? '—' : fieldValue(c.values[s]))]) } })
    }
    const matched = entity.aliases.map((alias) => this._resolution.matches.get(alias)).find((m): m is Match => !!m)
    if (matched) { sections.push({ title: 'How the reports were matched', fields: [{ label: 'Method', value: matched.method === 'service' ? 'matching service' : 'association rule' }, ...(matched.misfit !== undefined ? [{ label: 'Misfit', value: Number(matched.misfit.toFixed(3)) }] : [])] }) }
    return { sections: sections.slice(0, 12) }
  }
}
