import { CONTRACT_VERSION, EMPTY_PARAMS_SCHEMA, Manifest, ManifestSchema } from '../../../contract'
import { EntityFact, RelationFact } from '../../../compose/World'
import { Windower } from '../../../compose/translate/project'
import { rekeyer } from '../../../compose/translate/resolve'
import { CompiledTranslation, Rekey, compileTranslation } from '../../../compose/translate/translate'
import { logger } from '../../platform/logger'
import WorldHub, { Graph, Sink } from '../../world/WorldHub'
import { TranslatedSourceConfig } from '../config'
import { Close, OracleAdapter, PayloadSink, Subscriber, subscriberKey } from '../OracleAdapter'
import { Fetch, FileSystem, OpenSocket, Stop, Transport, fetchJson, httpJson, jsonLines, nodeFileSystem, renderUrl, wsJson } from './transports'

export interface TranslatedDeps {
  fetch?: Fetch
  openSocket?: OpenSocket
  files?: FileSystem
  now?: () => number
}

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

const TICK_MS: number = 1000

const factKey = (fact: { type: string, key: string }): string => `${fact.type}\u0000${fact.key}`

const relationKey = (fact: RelationFact): string => `${fact.type}\u0000${factKey(fact.from)}\u0000${factKey(fact.to)}`

const defaultOpenSocket: OpenSocket = (url) => new (globalThis as unknown as { WebSocket: new (url: string) => ReturnType<OpenSocket> }).WebSocket(url)

/**
 * TranslatedOracle
 *
 * @description A source made of configuration: each input's transport (polled JSON, a websocket, a JSON-lines file)
 *              delivers native answers, its bindings translate them into facts and occurrences, and a WorldHub
 *              merges the inputs into one context every viewer shares. Transports run only while someone watches. A
 *              polled input's answer replaces its last; pushed and streamed entities are kept for a while after they
 *              were last reported. Fast streams are windowed into counts on their entities.
 */

export default class TranslatedOracle implements OracleAdapter {

  readonly id: string

  private _config: TranslatedSourceConfig

  private _manifest: Manifest

  private _inputs: Input[]

  private _rekey: Rekey

  private _deps: Required<TranslatedDeps>

  private _hub: WorldHub

  private _windower: Windower = new Windower()

  private _stops: Stop[] = []

  private _timer: ReturnType<typeof setInterval> | undefined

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
    this._inputs = config.inputs.map((input) => ({
      id: input.id, polled: input.transport.kind === 'http-json', keepMs: input.keepSec * 1000,
      translation: compileTranslation(input.translate), transport: this._transport(input.transport), delivered: false, entities: new Map(), relations: new Map(),
    }))
    this._hub = new WorldHub({
      id: config.id, sources: config.inputs.map((input) => input.id), resolvers: config.resolvers, types: config.types, announce: config.announce,
      projection: { labels: context.labels, attrs: context.attrs }, endpoints: config.endpoints, fetch: this._deps.fetch, now: this._deps.now,
      ready: () => this._inputs.every((input) => input.delivered || !input.polled),
      decorate: (graph, world, now) => this._withCounts(graph, world, now),
    })
  }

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

  open(_context: unknown, _params: Record<string, unknown>, sink: PayloadSink, subscriber?: Subscriber): Close {
    if (!this._hub.viewers) { this._start() }
    const unsubscribe = this._hub.subscribe(subscriber ? subscriberKey(subscriber) : `anonymous-${Math.random()}`, sink as Sink)
    return () => {
      unsubscribe()
      if (!this._hub.viewers) { this._stop() }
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
    this._hub.reset()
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
    this._hub.occur(this._windower.add(translated.occurrences, now))
    input.delivered = true
    this._refresh()
  }

  private _refresh(): void {
    const now = this._deps.now()
    this._inputs.forEach((input) => {
      if (!input.polled) {
        input.entities.forEach((entry, key) => { if (now - entry.seen > input.keepMs) { input.entities.delete(key) } })
        input.relations.forEach((entry, key) => { if (now - entry.seen > input.keepMs) { input.relations.delete(key) } })
      }
      this._hub.set(input.id, { entities: [...input.entities.values()].map((entry) => entry.fact), relations: [...input.relations.values()].map((entry) => entry.fact) })
    })
    this._hub.refresh()
  }

  private _withCounts(graph: Graph, world: { idOf(ref: { type: string, key: string }): string | undefined }, now: number): Graph {
    const counts = this._windower.counts(now)
    if (!counts.length) { return graph }
    const byId = new Map<string, Record<string, number>>()
    counts.forEach(({ ref, property, count }) => {
      const id = world.idOf(ref)
      if (id) { byId.set(id, { ...byId.get(id), [property]: count }) }
    })
    return { ...graph, nodes: graph.nodes.map((node) => byId.has(node.id) ? { ...node, attrs: { ...node.attrs, ...byId.get(node.id) } } : node) }
  }
}
