import { CONTRACT_VERSION, DEFAULT_LIMITS, FEED_SOURCE, Link, Message, Node, Payload, Provenance, Translation, provenanceField, provenanceOf } from '../../contract'
import World, { Contribution, MergedEntity, Props } from '../../compose/World'
import { deliverable } from '../../compose/IdentityTable'
import HeldGraph, { factsOf, refOf } from '../../compose/heldGraph'
import { checkPayload } from '../../compose/policy/payload'
import { diffGraphs, graphFromJson, isEmptyDelta } from '../../compose/translate/graph'
import { keepAttrs } from '../../compose/translate/project'
import { provenances } from '../../compose/provenance'
import { CompiledTranslation, Occurrence, compileTranslation } from '../../compose/translate/translate'
import { BROWSER_NODE_PREFIX } from '../viewmodel/composition'

// A source this browser reads itself: a graph (a contract snapshot or { nodes, links }), or anything bindings translate.
export interface LocalSpec {
  id: string
  label: string
  format: 'graph' | 'translation'
  translation?: Translation
}

export interface LocalStatus {
  id: string
  entities: number
  error?: string
}

export type Graph = { nodes: Node[], links: Link[] }

export const SERVER: string = 'server'

export const BROWSER_PREFIX: string = BROWSER_NODE_PREFIX

const EXTRA_PREFIX: string = 'extra:'

// At most this many entities from one source the browser reads, so a large answer cannot stall the scene.
const MAX_LOCAL_ENTITIES: number = 5000

const slot = (type: string, key: string): string => `${type}\u0000${key}`

interface Local {
  spec: LocalSpec
  translation?: CompiledTranslation
  contribution: Contribution
  // A graph source's own nodes, so their fields other than attrs survive the merge.
  nodes: Map<string, Node>
  error?: string
}

/**
 * Composer
 *
 * @description Browser composition: the current server feed, any extra server feeds, and sources this browser reads
 *              itself, merged by the shared World into one stream for the scene. Until there is something to add it
 *              passes the server's messages through; from then on it sends its own, on the server feed's id with a
 *              seq of its own that keeps rising. Server entities keep the server's ids and fields; entities only this
 *              browser fetched are named `browser:<type>:<key>`. Every node carries its provenance as the server's
 *              projection writes it, with each source this browser reads as one more source.
 *              Entities merge by type and key; resolvers that need a server, such as matching services, do not run.
 *              Local answers pass the same payload checks the server's boundary applies.
 */

export default class Composer {

  private _emit: (message: Message) => void

  private _status: (status: LocalStatus) => void

  private _feed: string | undefined

  private _seq: number = 0

  private _server: HeldGraph = new HeldGraph()

  private _extras: Map<string, { label: string, held: HeldGraph }> = new Map()

  private _locals: Map<string, Local> = new Map()

  private _world: World = this._newWorld()

  private _graph: Graph = { nodes: [], links: [] }

  private _composing: boolean = false

  private _activities: number = 0

  constructor(emit: (message: Message) => void, status: (status: LocalStatus) => void = () => {}) {
    this._emit = emit
    this._status = status
  }

  get composing(): boolean { return this._composing }

  private _sources(): string[] { return [SERVER, ...[...this._extras.keys()].map((id) => EXTRA_PREFIX + id), ...[...this._locals.keys()].map((id) => BROWSER_PREFIX + id)] }

  private _newWorld(): World { return new World({ precedence: this._sources() }) }

  // A world whose precedence already lists a source being added, so its values rank after the server's.
  private _newWorldWith(local: string): World { return new World({ precedence: [...this._sources(), BROWSER_PREFIX + local] }) }

  private _send(payload: Payload): void {
    if (!this._feed) { return }
    this._emit({ ...payload, contractVersion: CONTRACT_VERSION, feed: this._feed, seq: ++this._seq } as Message)
  }

  // What the scene already holds from the server, so composition can start from it without sending it again.
  seed(message: Message): void {
    const composing = this._composing
    this._composing = false
    const emit = this._emit
    this._emit = () => {}
    this.server(message)
    this._emit = emit
    this._composing = composing
  }

  // The current server feed's messages. A new feed starts the merge over; what this browser reads stays.
  server(message: Message): void {
    if (message.feed !== this._feed) {
      this._feed = message.feed
      this._seq = 0
      this._server = new HeldGraph()
      this._world = this._newWorld()
      this._graph = { nodes: [], links: [] }
    }
    if (message.type === 'snapshot') { this._server.snapshot(message.graph) }
    if (message.type === 'delta') { this._server.delta(message.delta) }
    if (!this._composing) {
      this._seq = message.seq
      this._emit(message)
      return
    }
    if (message.type === 'snapshot' || message.type === 'delta') { this._recompose(message.type === 'snapshot'); return }
    this._send(message as Payload)
  }

  // An extra server feed's messages, merged after the current feed's.
  extra(id: string, label: string, message: Message): void {
    const entry = this._extras.get(id) ?? { label, held: new HeldGraph() }
    this._extras.set(id, entry)
    if (message.type === 'snapshot') { entry.held.snapshot(message.graph) }
    if (message.type === 'delta') { entry.held.delta(message.delta) }
    if (message.type === 'snapshot' || message.type === 'delta') { this._start() }
  }

  addLocal(spec: LocalSpec): void {
    this._world = this._newWorldWith(spec.id)
    let translation: CompiledTranslation | undefined
    let error: string | undefined
    if (spec.format === 'translation') {
      try { translation = compileTranslation(spec.translation ?? {}) } catch (err) { error = (err as Error).message }
    }
    this._locals.set(spec.id, { spec, translation, contribution: { entities: [], relations: [] }, nodes: new Map(), ...(error ? { error } : {}) })
    this._status({ id: spec.id, entities: 0, ...(error ? { error } : {}) })
    this._start()
  }

  // One answer from a source this browser reads. A graph replaces the last; translated facts gather.
  local(id: string, json: unknown): void {
    const entry = this._locals.get(id)
    if (!entry || (entry.spec.format === 'translation' && !entry.translation)) { return }
    let occurrences: Occurrence[] = []
    try {
      if (entry.spec.format === 'graph') {
        const graph = graphFromJson(json)
        const checked = checkPayload({ type: 'snapshot', graph: { nodes: graph.nodes, links: graph.links } }, DEFAULT_LIMITS)
        if (!checked.ok) { throw new Error(`not a graph the contract accepts: ${checked.issues.slice(0, 2).join('; ')}`) }
        if (checked.payload.type !== 'snapshot') { return }
        const kept = checked.payload.graph.nodes.slice(0, MAX_LOCAL_ENTITIES)
        entry.contribution = factsOf(kept, checked.payload.graph.links)
        entry.nodes = new Map(kept.map((node) => { const ref = refOf(node); return [slot(ref.type, ref.key), node] }))
      } else {
        const translated = (entry.translation as CompiledTranslation).translate(json)
        const byKey = new Map(entry.contribution.entities.map((fact) => [slot(fact.type, fact.key), fact]))
        translated.contribution.entities.forEach((fact) => byKey.set(slot(fact.type, fact.key), fact))
        entry.contribution = { entities: [...byKey.values()].slice(-MAX_LOCAL_ENTITIES), relations: [...entry.contribution.relations, ...translated.contribution.relations].slice(-MAX_LOCAL_ENTITIES) }
        occurrences = translated.occurrences
      }
      delete entry.error
    } catch (err) {
      entry.error = (err as Error).message
    }
    this._status({ id, entities: entry.contribution.entities.length, ...(entry.error ? { error: entry.error } : {}) })
    this._recompose(false, occurrences)
  }

  remove(id: string): void {
    this._locals.delete(id)
    this._extras.delete(id)
    this._world = this._newWorld()
    this._recompose(false)
  }

  private _start(): void {
    if (!this._composing && this._feed) {
      this._composing = true
      this._world = this._newWorld()
      this._recompose(true)
      return
    }
    this._recompose(false)
  }

  // A server feed's own nodes by type and key, so their fields (provenance among them) survive the merge.
  private _heldNodes(source: string): Map<string, Node> {
    const held = source === SERVER ? this._server : this._extras.get(source.slice(EXTRA_PREFIX.length))?.held
    const out = new Map<string, Node>()
    held?.nodes().forEach((node) => { const ref = refOf(node); out.set(slot(ref.type, ref.key), node) })
    return out
  }

  private _serverIds(): Map<string, Node> { return this._heldNodes(SERVER) }

  private _recompose(snapshot: boolean, occurrences: Occurrence[] = []): void {
    if (!this._composing || !this._feed) { return }
    const world = this._world
    const sources = this._sources()
    const contributions = new Map<string, Contribution>([[SERVER, this._server.contribution()]])
    this._extras.forEach((entry, id) => contributions.set(EXTRA_PREFIX + id, entry.held.contribution()))
    this._locals.forEach((entry, id) => contributions.set(BROWSER_PREFIX + id, entry.contribution))
    sources.forEach((source) => { const c = contributions.get(source); if (c) { world.set(source, c) } else { world.retract(source) } })

    const servers = this._serverIds()
    const idOf = (entity: MergedEntity): string => {
      const own = entity.aliases.map((alias) => servers.get(slot(entity.type, alias))).find((node): node is Node => !!node)
      return own ? own.id : `${BROWSER_PREFIX}${entity.id}`
    }
    const entities = world.entities()
    const ids = new Map(entities.map((entity) => [entity.id, idOf(entity)]))
    const held = new Map(sources.filter((source) => !source.startsWith(BROWSER_PREFIX)).map((source) => [source, this._heldNodes(source)]))
    // The node a server feed sent for this entity, whose provenance says which sources stand behind that feed.
    const sent = (entity: MergedEntity, source: string): Node | undefined => entity.aliases.map((alias) => held.get(source)?.get(slot(entity.type, alias))).find((node): node is Node => !!node)
    // The sources a World source stands for: a server feed's own provenance, else the feed; a browser source by label.
    const namesOf = (entity: MergedEntity, source: string): string[] => {
      if (source.startsWith(BROWSER_PREFIX)) { return [this._locals.get(source.slice(BROWSER_PREFIX.length))?.spec.label ?? source] }
      const node = sent(entity, source)
      if (node?.provenance) { return provenanceOf(node).sources }
      return [source === SERVER ? FEED_SOURCE : this._extras.get(source.slice(EXTRA_PREFIX.length))?.label ?? source]
    }
    const provenance = provenances(entities, (entity) => entity.sources.flatMap((source) => namesOf(entity, source)),
      (entity) => [...entity.conflicts.map((conflict) => conflict.property), ...entity.sources.flatMap((source) => { const node = sent(entity, source); return node ? provenanceOf(node).disputed : [] })])
    const nodes = entities.map((entity): Node => {
      const own = entity.aliases.map((alias) => servers.get(slot(entity.type, alias))).find((node): node is Node => !!node)
      const props: Props = { ...entity.props }
      const label = props.label
      delete props.label
      const reported = provenance.get(entity.id) as Provenance
      const stub = entity.stub || (entity.sources.length > 0 && entity.sources.every((source) => { const node = sent(entity, source); return !!node && provenanceOf(node).stub }))
      const attrs = keepAttrs(props)
      const field = { provenance: provenanceField({ ...reported, stub }) }
      if (own) { return { ...own, ...(Object.keys(attrs).length ? { attrs } : {}), ...field } }
      const local = [...this._locals.values()].flatMap((entry) => entity.aliases.map((alias) => entry.nodes.get(slot(entity.type, alias)))).find((node): node is Node => !!node)
      return { ...local, id: ids.get(entity.id) as string, kind: entity.type, label: typeof label === 'string' ? label : entity.key, ...(Object.keys(attrs).length ? { attrs } : {}), ...field }
    })
    const serverLinks = new Map(this._server.links().map((link) => [`${link.source}\u0000${link.target}`, link]))
    const links = world.relations().flatMap((relation): Link[] => {
      const source = ids.get(relation.from), target = ids.get(relation.to)
      if (!source || !target) { return [] }
      return [serverLinks.get(`${source}\u0000${target}`) ?? { source, target, kind: relation.type }]
    })
    const next = { nodes, links }
    const events = world.takeEvents()
    const previous = this._graph
    this._graph = next

    if (snapshot) {
      this._send({ type: 'snapshot', graph: next })
    } else {
      const delta = diffGraphs(previous, next)
      if (!isEmptyDelta(delta)) {
        const before = new Set(previous.nodes.map((n) => n.id)), after = new Set(next.nodes.map((n) => n.id))
        const identity = deliverable(events.map((e) => ({ ...e, from: ids.get(e.from) ?? `${BROWSER_PREFIX}${e.from}`, into: ids.get(e.into) ?? `${BROWSER_PREFIX}${e.into}` })), before, after)
        this._send({ type: 'delta', delta, ...(identity.length ? { identity } : {}) })
      }
    }
    occurrences.forEach((occurrence) => {
      if (!('key' in occurrence.on)) { return }
      const worldId = world.idOf(occurrence.on)
      const node = worldId ? ids.get(worldId) : undefined
      if (!node) { return }
      this._send({ type: 'activity', activity: { id: `browser-${++this._activities}`, kind: occurrence.type, at: new Date(occurrence.at ?? Date.now()).toISOString(), node, ...(occurrence.label ? { label: occurrence.label } : {}), ...(occurrence.attrs ? { attrs: occurrence.attrs } : {}) } })
    })
  }
}
