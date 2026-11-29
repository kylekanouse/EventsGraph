import { Activity, CONTRACT_VERSION, EMPTY_PARAMS_SCHEMA, Link, Manifest, ManifestSchema, Node, Payload, ServiceResolver } from '../../../contract'
import World, { EntityFact, RelationFact } from '../../../compose/World'
import { deliverable } from '../../../compose/IdentityTable'
import { mergeRulesOf } from '../../../compose/ontology'
import { compile } from '../../../compose/translate/expression'
import { diffGraphs, isEmptyDelta } from '../../../compose/translate/graph'
import { CompiledProjection, Windower, compileProjection } from '../../../compose/translate/project'
import { Answer, rekeyer, resolve, toAsk } from '../../../compose/translate/resolve'
import { CompiledTranslation, Occurrence, Rekey, compileTranslation } from '../../../compose/translate/translate'
import { logger } from '../../platform/logger'
import { TranslatedSourceConfig } from '../config'
import { Close, OracleAdapter, PayloadSink } from '../OracleAdapter'
import { Fetch, FileSystem, OpenSocket, Stop, Transport, fetchJson, httpJson, jsonLines, nodeFileSystem, renderUrl, wsJson } from './transports'

export interface TranslatedDeps {
  fetch?: Fetch
  openSocket?: OpenSocket
  files?: FileSystem
  now?: () => number
}

type Graph = { nodes: Node[], links: Link[] }

interface Input {
  id: string
  polled: boolean
  keepMs: number
  translation: CompiledTranslation
  transport: Transport
  delivered: boolean
  entities: Map<string, { fact: EntityFact, seen: number }>
  relations: Map<string, { fact: RelationFact, seen: number }>
}

const MAX_LOOKUPS_IN_FLIGHT: number = 2

const TICK_MS: number = 1000

const RETRY_LOOKUP_MS: number = 60000

const factKey = (fact: { type: string, key: string }): string => `${fact.type}\u0000${fact.key}`

const relationKey = (fact: RelationFact): string => `${fact.type}\u0000${factKey(fact.from)}\u0000${factKey(fact.to)}`

const ids = (graph: Graph): Set<string> => new Set(graph.nodes.map((node) => node.id))

const defaultOpenSocket: OpenSocket = (url) => new (globalThis as unknown as { WebSocket: new (url: string) => ReturnType<OpenSocket> }).WebSocket(url)

/**
 * TranslatedOracle
 *
 * @description A source made of configuration: each input's transport (polled JSON, a websocket, a JSON-lines file)
 *              delivers native answers, its bindings translate them into facts and occurrences, resolvers say which
 *              inputs' entities are one, and one World merges them into a single context every viewer shares.
 *              Transports run only while someone watches. A polled input's answer replaces its last; pushed and
 *              streamed entities are kept for a while after they were last reported.
 */

export default class TranslatedOracle implements OracleAdapter {

  readonly id: string

  private _config: TranslatedSourceConfig

  private _manifest: Manifest

  private _inputs: Input[]

  private _rekey: Rekey

  private _projection: CompiledProjection

  private _services: Array<{ resolver: ServiceResolver, key: (json: unknown) => unknown, misfit?: (json: unknown) => unknown }>

  private _deps: Required<TranslatedDeps>

  private _world: World

  private _answers: Map<string, Answer> = new Map()

  private _asked: Set<string> = new Set()

  private _inFlight: number = 0

  private _windower: Windower = new Windower()

  private _pending: Occurrence[] = []

  private _graph: Graph = { nodes: [], links: [] }

  private _sinks: Set<PayloadSink> = new Set()

  private _stops: Stop[] = []

  private _timer: ReturnType<typeof setInterval> | undefined

  private _activities: number = 0

  private _settled: boolean = false

  constructor(config: TranslatedSourceConfig, deps: TranslatedDeps = {}) {
    this._config = config
    this.id = config.id
    this._deps = { fetch: deps.fetch ?? (globalThis.fetch as unknown as Fetch), openSocket: deps.openSocket ?? defaultOpenSocket, files: deps.files ?? nodeFileSystem, now: deps.now ?? Date.now }
    const { context } = config
    this._manifest = ManifestSchema.parse({
      contractVersion: CONTRACT_VERSION,
      oracle: { id: config.id, label: config.label ?? config.id, ...(config.description ? { description: config.description } : {}) },
      contexts: [{
        id: context.id, label: context.label, streamable: true, params: EMPTY_PARAMS_SCHEMA,
        ...(context.fields ? { fields: context.fields } : {}), ...(context.kinds ? { kinds: context.kinds } : {}),
        ...(context.encoding ? { encoding: context.encoding } : {}), ...(context.views ? { views: context.views } : {}),
      }],
    })
    this._rekey = rekeyer(config.resolvers)
    this._projection = compileProjection({ labels: context.labels, attrs: context.attrs })
    this._services = config.resolvers.flatMap((resolver) => resolver.kind === 'service'
      ? [{ resolver, key: compile(resolver.answer.key), ...(resolver.answer.misfit ? { misfit: compile(resolver.answer.misfit) } : {}) }] : [])
    this._inputs = config.inputs.map((input) => ({
      id: input.id, polled: input.transport.kind === 'http-json', keepMs: input.keepSec * 1000,
      translation: compileTranslation(input.translate), transport: this._transport(input.transport), delivered: false, entities: new Map(), relations: new Map(),
    }))
    this._world = this._newWorld()
  }

  private _newWorld(): World { return new World(mergeRulesOf(this._config.types, this._config.inputs.map((input) => input.id))) }

  private _transport(transport: TranslatedSourceConfig['inputs'][number]['transport']): Transport {
    const { endpoints } = this._config, { fetch, openSocket, files, now } = this._deps
    if (transport.kind === 'http-json') { return httpJson(endpoints[transport.endpoint], transport.intervalSec, transport.timeoutMs, fetch, now) }
    if (transport.kind === 'ws-json') {
      const snapshot = transport.snapshot ? endpoints[transport.snapshot] : undefined
      return wsJson(endpoints[transport.endpoint], openSocket, snapshot ? () => fetchJson(fetch, renderUrl(snapshot, now()), 10000) : undefined, now)
    }
    return jsonLines(transport.file, transport.from, transport.intervalMs, files)
  }

  manifest(): Manifest { return this._manifest }

  open(_context: unknown, _params: Record<string, unknown>, sink: PayloadSink): Close {
    if (!this._sinks.size) { this._start() }
    this._sinks.add(sink)
    sink({ type: 'snapshot', graph: this._graph, at: new Date(this._deps.now()).toISOString() })
    return () => {
      this._sinks.delete(sink)
      if (!this._sinks.size) { this._stop() }
    }
  }

  private _start(): void {
    this._stops = this._inputs.map((input) => input.transport.start({
      data: (json) => this._receive(input, json),
      error: (err) => logger.warn({ oracle: this.id, input: input.id, err: err.message }, 'translated: input failed'),
    }))
    this._timer = setInterval(() => this._refresh(), TICK_MS)
  }

  private _stop(): void {
    this._stops.forEach((stop) => stop())
    this._stops = []
    clearInterval(this._timer)
    this._inputs.forEach((input) => { input.entities.clear(); input.relations.clear(); input.delivered = false })
    this._world = this._newWorld()
    this._graph = { nodes: [], links: [] }
    this._pending = []
    this._settled = false
  }

  private _receive(input: Input, json: unknown): void {
    const now = this._deps.now()
    let translated
    try { translated = input.translation.translate(json, this._rekey) } catch (err) {
      logger.warn({ oracle: this.id, input: input.id, err: (err as Error).message }, 'translated: answer not read')
      return
    }
    if (translated.dropped) { logger.debug({ oracle: this.id, input: input.id, dropped: translated.dropped }, 'translated: items without a key dropped') }
    if (input.polled) { input.entities.clear(); input.relations.clear() }
    translated.contribution.entities.forEach((fact) => {
      const before = input.entities.get(factKey(fact))
      input.entities.set(factKey(fact), { fact: input.polled || !before ? fact : { ...fact, props: { ...before.fact.props, ...fact.props } }, seen: now })
    })
    translated.contribution.relations.forEach((fact) => input.relations.set(relationKey(fact), { fact, seen: now }))
    this._pending.push(...this._windower.add(translated.occurrences, now))
    input.delivered = true
    this._refresh()
  }

  private get _ready(): boolean { return this._inputs.every((input) => input.delivered || !input.polled) }

  private _refresh(): void {
    const now = this._deps.now()
    const byInput = new Map<string, EntityFact[]>()
    this._inputs.forEach((input) => {
      if (!input.polled) {
        input.entities.forEach((entry, key) => { if (now - entry.seen > input.keepMs) { input.entities.delete(key) } })
        input.relations.forEach((entry, key) => { if (now - entry.seen > input.keepMs) { input.relations.delete(key) } })
      }
      const entities = [...input.entities.values()].map((entry) => entry.fact)
      byInput.set(input.id, entities)
      this._world.set(input.id, { entities, relations: [...input.relations.values()].map((entry) => entry.fact) })
    })

    const resolution = resolve(byInput, this._config.resolvers, this._answers)
    new Set(this._config.resolvers.filter((r) => r.kind !== 'mapping').map((r) => r.type)).forEach((type) => this._world.identify(type, resolution.groups.get(type) ?? []))

    const events = this._world.takeEvents()
    const previous = this._graph
    const next = this._withCounts(this._projection.graph(this._world), now)
    const delta = diffGraphs(previous, next)
    this._graph = next
    const pending = this._pending
    this._pending = []

    if (!isEmptyDelta(delta)) {
      const identity = deliverable(events, ids(previous), ids(next))
      this._send({ type: 'delta', delta, ...(identity.length ? { identity } : {}), at: new Date(now).toISOString() })
    }
    // The first world every input has filled is the starting point; only what appears after it is announced.
    if (this._settled) { this._announce(previous, next, now) }
    this._settled = this._ready
    pending.forEach((occurrence) => {
      const activity = this._projection.activity(this._world, occurrence, this._activityId(), now)
      if (activity) { this._send({ type: 'activity', activity }) }
    })
    this._askServices(byInput)
  }

  private _withCounts(graph: Graph, now: number): Graph {
    const counts = this._windower.counts(now)
    if (!counts.length) { return graph }
    const byId = new Map<string, Record<string, number>>()
    counts.forEach(({ ref, property, count }) => {
      const id = this._world.idOf(ref)
      if (id) { byId.set(id, { ...byId.get(id), [property]: count }) }
    })
    return { ...graph, nodes: graph.nodes.map((node) => byId.has(node.id) ? { ...node, attrs: { ...node.attrs, ...byId.get(node.id) } } : node) }
  }

  private _announce(previous: Graph, next: Graph, now: number): void {
    if (!this._config.announce.length) { return }
    const before = ids(previous)
    next.nodes.filter((node) => !before.has(node.id)).forEach((node) => {
      this._config.announce.filter((rule) => rule.added === node.kind).forEach((rule) => {
        const activity: Activity = { id: this._activityId(), kind: rule.occurrence, at: new Date(now).toISOString(), node: node.id, ...(node.label ? { label: node.label } : {}) }
        this._send({ type: 'activity', activity })
      })
    })
  }

  private _activityId(): string { return `${this.id}-${++this._activities}` }

  private _send(payload: Payload): void { this._sinks.forEach((sink) => sink(payload)) }

  private _askServices(byInput: ReadonlyMap<string, ReadonlyArray<EntityFact>>): void {
    this._services.forEach((service) => {
      const { resolver } = service
      toAsk(byInput, resolver, this._asked).forEach((fact) => {
        if (this._inFlight >= MAX_LOOKUPS_IN_FLIGHT) { return }
        const slot = factKey(fact)
        const sent = resolver.send ? fact.props[resolver.send] : fact.key
        if (sent === undefined) { return }
        this._asked.add(slot)
        this._inFlight++
        fetchJson(this._deps.fetch, renderUrl(this._config.endpoints[resolver.endpoint], this._deps.now(), String(sent)), 10000)
          .then((json) => {
            const key = service.key(json), misfit = service.misfit?.(json)
            this._answers.set(slot, { key: typeof key === 'string' || typeof key === 'number' ? String(key) : null, ...(typeof misfit === 'number' ? { misfit } : {}) })
          }, (err: Error & { status?: number }) => {
            if (err.status !== undefined && resolver.none?.includes(err.status)) { this._answers.set(slot, { key: null }); return }
            setTimeout(() => this._asked.delete(slot), RETRY_LOOKUP_MS).unref?.()
            logger.warn({ oracle: this.id, resolver: resolver.endpoint, err: err.message }, 'translated: lookup failed')
          })
          .finally(() => {
            this._inFlight--
            if (this._sinks.size) { this._refresh() }
          })
      })
    })
  }
}
