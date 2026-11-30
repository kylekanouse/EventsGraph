import {
  ActionCaller, ActionDescriptor, ActionResult, CONTRACT_VERSION, EMPTY_PARAMS_SCHEMA, Link, Manifest, ManifestContext, ManifestSchema, Node, Payload,
  RunActionRequest, fieldKey,
} from '../../contract'
import { logger } from '../platform/logger'
import { COMPOSITE_ORACLE, CompositeConfig } from '../sources/config'
import { Close, ControlDescriptor, OracleAdapter, PayloadSink, Subscriber, subscriberKey } from '../sources/OracleAdapter'
import { Contribution } from '../../compose/World'
import { rekeyer } from '../../compose/translate/resolve'
import { Occurrence, Rekey } from '../../compose/translate/translate'
import HeldGraph, { factsOf, refOf } from '../../compose/heldGraph'
import WorldHub, { Fetch, HEALTH_FIELDS, HEALTH_KIND, Performed, Sink, intentAction } from './WorldHub'

// How the composite reaches its members: the registry's own paths, so every member payload passes its feed boundary
// and every member action its broker.
export interface SourcePort {
  context(oracle: string, context: string): ManifestContext | undefined
  open(request: { oracle: string, context: string, params: Record<string, unknown> }, sink: (payload: Payload) => void, subscriber: Subscriber): Promise<Close>
  action(source: { oracle: string, context: string }, request: RunActionRequest, target: Node | undefined, caller: { session: string, by: ActionCaller }): Promise<ActionResult>
}

export interface CompositeDeps {
  fetch?: Fetch
  now?: () => number
}

type Member = CompositeConfig['sources'][number]

interface Running {
  config: CompositeConfig
  rekey: Rekey
  hub: WorldHub
  members: Map<string, { member: Member, held: HeldGraph, close?: Close, delivered: boolean, disconnected: boolean }>
  timer?: ReturnType<typeof setTimeout>
}

const REFRESH_MS: number = 250

const SEPARATOR: string = '.'


// A composite's mapping tables apply to its members' keys, as a translated source's apply to its inputs'.
const rekeyed = (contribution: Contribution, rekey: Rekey): Contribution => ({
  entities: contribution.entities.map((fact) => ({ ...fact, key: rekey(fact.type, fact.key) })),
  relations: contribution.relations.map((fact) => ({ ...fact, from: { ...fact.from, key: rekey(fact.from.type, fact.from.key) }, to: { ...fact.to, key: rekey(fact.to.type, fact.to.key) } })),
})

const rekeyedOccurrence = (occurrence: Occurrence, rekey: Rekey): Occurrence => ({
  ...occurrence,
  on: 'key' in occurrence.on ? { ...occurrence.on, key: rekey(occurrence.on.type, occurrence.on.key) }
    : { from: { ...occurrence.on.from, key: rekey(occurrence.on.from.type, occurrence.on.from.key) }, to: { ...occurrence.on.to, key: rekey(occurrence.on.to.type, occurrence.on.to.key) } },
})

const MEMBER_PARAMS = (members: Member[]) => ({ type: 'object' as const, properties: { source: { type: 'string' as const, title: 'Source', enum: members.map((m) => m.id) } }, required: ['source'] })

/**
 * CompositeOracle
 *
 * @description The composite oracle: each composite context merges member contexts of any sources into one World,
 *              shared by every viewer and reference-counted: members open with the first viewer and close with the
 *              last. Members' nodes and links become facts by their kinds and ids, and resolvers say which members'
 *              entities are one. Each member's health is a node of its own. Details are attributed to members; a
 *              member's read actions run on the member that holds the entity, and what they add goes to the asking
 *              viewer's overlay only. The operator can disconnect a member, which retracts exactly its facts.
 */

export default class CompositeOracle implements OracleAdapter {

  readonly id: string = COMPOSITE_ORACLE

  private _configs: CompositeConfig[]

  private _port: SourcePort

  private _deps: Required<CompositeDeps>

  private _running: Map<string, Running> = new Map()

  constructor(configs: CompositeConfig[], port: SourcePort, deps: CompositeDeps = {}) {
    this._configs = configs
    this._port = port
    this._deps = { fetch: deps.fetch ?? (globalThis.fetch as unknown as Fetch), now: deps.now ?? Date.now }
  }

  private _label(config: CompositeConfig, member: string): string { return config.sources.find((m) => m.id === member)?.label ?? member }

  // A member's read and navigate actions, named for the member; a write never passes through a composite.
  private _memberActions(config: CompositeConfig): Array<{ member: Member, action: ActionDescriptor, exposed: ActionDescriptor }> {
    return config.sources.flatMap((member) => (this._port.context(member.oracle, member.context)?.actions ?? [])
      .filter((action) => action.effect !== 'write' && action.target === 'node')
      .map((action) => ({
        member, action,
        exposed: {
          ...action, id: `${member.id}${SEPARATOR}${action.id}`.slice(0, 100), label: `${action.label} (${member.label ?? member.id})`.slice(0, 200),
          ...(action.effect === 'read' && action.result === 'delta' ? { result: 'message' as const, description: `${action.description ?? action.label}; what it finds is added to your view only`.slice(0, 500) } : {}),
        },
      })))
  }

  private _context(config: CompositeConfig): ManifestContext {
    const declared = config.fields?.node ?? []
    const keys = new Set(declared.map(fieldKey))
    return {
      id: config.id, label: config.label, streamable: true, params: EMPTY_PARAMS_SCHEMA,
      fields: { ...config.fields, node: [...declared, ...HEALTH_FIELDS.filter((field) => !keys.has(fieldKey(field)))] },
      kinds: { ...config.kinds, node: [...(config.kinds?.node ?? []).filter((k) => k.kind !== HEALTH_KIND), { kind: HEALTH_KIND, label: 'Source', plural: 'Sources', hidden: true }] },
      ...(config.encoding ? { encoding: config.encoding } : {}),
      ...(config.views ? { views: config.views } : {}),
      actions: [
        { id: 'describe', label: 'Details', target: 'node', effect: 'read', result: 'details' },
        ...config.intents.map(intentAction),
        ...this._memberActions(config).map(({ exposed }) => exposed),
      ],
    }
  }

  manifest(): Manifest {
    return ManifestSchema.parse({
      contractVersion: CONTRACT_VERSION,
      oracle: { id: COMPOSITE_ORACLE, label: 'Composite contexts', description: 'Contexts that merge other sources into one world.' },
      contexts: this._configs.map((config) => this._context(config)),
    })
  }

  private _hub(config: CompositeConfig): WorldHub {
    return new WorldHub({
      id: `${COMPOSITE_ORACLE}-${config.id}`, sources: config.sources.map((m) => m.id), resolvers: config.resolvers, types: config.types,
      announce: config.announce, projection: { labels: { '*': '@coalesce(label, key)', ...config.labels }, attrs: config.attrs },
      endpoints: config.endpoints, fetch: this._deps.fetch, now: this._deps.now, cap: config.cap,
      ready: () => [...(this._running.get(config.id)?.members.values() ?? [])].every((m) => m.delivered || m.disconnected),
      health: { kind: HEALTH_KIND, label: (member) => this._label(config, member) },
    })
  }

  private _runningFor(contextId: string): Running {
    let running = this._running.get(contextId)
    if (running) { return running }
    const config = this._configs.find((c) => c.id === contextId)
    if (!config) { throw new Error(`no composite context ${contextId}`) }
    running = { config, rekey: rekeyer(config.resolvers), hub: this._hub(config), members: new Map(config.sources.map((member) => [member.id, { member, held: new HeldGraph(), delivered: false, disconnected: false }])) }
    this._running.set(contextId, running)
    return running
  }

  open(context: ManifestContext, _params: Record<string, unknown>, sink: PayloadSink, subscriber?: Subscriber): Close {
    const running = this._runningFor(context.id)
    const first = !running.hub.viewers
    const unsubscribe = running.hub.subscribe(subscriber ? subscriberKey(subscriber) : `anonymous-${Math.random()}`, sink as Sink)
    if (first) { running.members.forEach((_m, id) => { void this._connect(running, id) }) }
    return () => {
      unsubscribe()
      if (running.hub.viewers) { return }
      running.members.forEach((entry) => { entry.close?.(); entry.close = undefined; entry.held = new HeldGraph(); entry.delivered = false })
      clearTimeout(running.timer)
      running.timer = undefined
      running.hub.reset()
    }
  }

  private _schedule(running: Running): void {
    if (running.timer) { return }
    running.timer = setTimeout(() => { running.timer = undefined; running.hub.refresh() }, REFRESH_MS)
  }

  private async _connect(running: Running, id: string): Promise<void> {
    const entry = running.members.get(id)
    if (!entry || entry.close) { return }
    entry.disconnected = false
    const { hub } = running
    let received = 0
    hub.setHealth(id, { status: 'opening', received })
    const sink = (payload: Payload): void => {
      received++
      const lastAt = this._deps.now()
      if (payload.type === 'snapshot') { entry.held.snapshot(payload.graph); entry.delivered = true }
      if (payload.type === 'delta' && !entry.held.delta(payload.delta)) { logger.warn({ composite: running.config.id, member: id }, 'composite: member delta broke the graph rules') }
      if (payload.type === 'snapshot' || payload.type === 'delta') { hub.set(id, rekeyed(entry.held.contribution(), running.rekey)) }
      if (payload.type === 'activity') {
        const occurrence = entry.held.occurrence(payload.activity)
        if (occurrence) { hub.occur([rekeyedOccurrence(occurrence, running.rekey)]) }
      }
      const status = payload.type === 'error' ? 'failed' : payload.type === 'complete' ? 'ended' : 'live'
      hub.setHealth(id, { status, received, lastAt, ...(payload.type === 'error' ? { error: payload.message } : {}) })
      if (payload.type === 'error') { entry.delivered = true }
      this._schedule(running)
    }
    try {
      const close = await this._port.open({ oracle: entry.member.oracle, context: entry.member.context, params: entry.member.params }, sink, { session: `${COMPOSITE_ORACLE}:${running.config.id}`, feed: id })
      if (!running.hub.viewers || entry.disconnected) { close(); return }
      entry.close = close
    } catch (err) {
      entry.delivered = true
      hub.setHealth(id, { status: 'failed', received, error: (err as Error).message })
      logger.warn({ composite: running.config.id, member: id, err: (err as Error).message }, 'composite: member could not be opened')
      this._schedule(running)
    }
  }

  private _disconnect(running: Running, id: string): void {
    const entry = running.members.get(id)
    if (!entry) { return }
    entry.close?.()
    entry.close = undefined
    entry.disconnected = true
    entry.held = new HeldGraph()
    running.hub.retract(id)
    running.hub.setHealth(id, { status: 'disconnected', received: running.hub.health(id)?.received ?? 0 })
    running.hub.refresh()
  }

  controls(context: ManifestContext): ControlDescriptor[] {
    const config = this._configs.find((c) => c.id === context.id)
    if (!config) { return [] }
    return [
      { id: 'disconnect', label: 'Disconnect a source', description: 'Retracts everything the source contributed, for every viewer of this context', params: MEMBER_PARAMS(config.sources) },
      { id: 'reconnect', label: 'Reconnect a source', params: MEMBER_PARAMS(config.sources) },
    ]
  }

  async control(context: ManifestContext, control: ControlDescriptor, params: Record<string, unknown>): Promise<string> {
    const running = this._runningFor(context.id)
    const id = String(params.source)
    const label = this._label(running.config, id)
    if (control.id === 'disconnect') {
      this._disconnect(running, id)
      return `${label} disconnected; its facts are retracted`
    }
    if (!running.hub.viewers) { return `${label} will connect when someone opens this context` }
    await this._connect(running, id)
    return `${label} reconnected`
  }

  async run(context: ManifestContext, action: ActionDescriptor, target: Node | Link | undefined, params: Record<string, unknown>, subscriber?: Subscriber): Promise<ActionResult> {
    const running = this._runningFor(context.id)
    const viewer = subscriber ? subscriberKey(subscriber) : undefined
    const node = target && 'id' in target ? target : undefined
    if (!node) { throw new Error('composite actions act on a node') }
    const label = (member: string): string => this._label(running.config, member)
    const call = (member: Member, actionId: string, entityId: string): Promise<ActionResult> => {
      const entry = running.members.get(member.id)
      const entity = running.hub.entity(entityId, viewer)
      const own = entity && entry ? entry.held.nodes().find((n) => { const ref = refOf(n); return ref.type === entity.type && entity.aliases.includes(running.rekey(ref.type, ref.key)) }) : undefined
      if (!entry || !own) { return Promise.reject(new Error(`${label(member.id)} has nothing on this entity`)) }
      return this._port.action({ oracle: member.oracle, context: member.context }, { feed: subscriber?.feed ?? 'composite', action: actionId, target: { node: own.id }, params }, own, { session: subscriber?.session ?? COMPOSITE_ORACLE, by: subscriber?.by ?? 'viewer' })
    }

    if (action.id === 'describe') {
      const own = running.hub.describe(node.id, label, viewer)
      const entity = running.hub.entity(node.id, viewer)
      const asked = running.config.sources.filter((m) => entity?.sources.includes(m.id) && this._port.context(m.oracle, m.context)?.actions?.some((a) => a.id === 'describe'))
      const answers = await Promise.allSettled(asked.map((m) => call(m, 'describe', node.id)))
      const sections = asked.flatMap((m, i) => {
        const answer = answers[i]
        if (answer.status === 'rejected') { return [{ title: `${label(m.id)} could not say`.slice(0, 200), fields: [{ label: 'Reason', value: String((answer.reason as Error).message).slice(0, 2000) }] }] }
        return answer.value.type === 'details' ? answer.value.details.sections.map((section) => ({ ...section, title: `${label(m.id)}: ${section.title}`.slice(0, 200) })) : []
      })
      return { type: 'details', details: { sections: [...own.sections, ...sections].slice(0, 12) } }
    }

    const intent = running.config.intents.find((candidate) => candidate.intent === action.id)
    if (intent) {
      const bound = running.config.bindings.filter((b) => b.intent === intent.intent && !running.members.get(b.source)?.disconnected)
      return running.hub.runIntent({
        intent, target: node.id, params, viewer, label,
        caller: { session: subscriber?.session ?? COMPOSITE_ORACLE, by: subscriber?.by ?? 'viewer' },
        bound: running.config.sources.map((m) => m.id).filter((id) => bound.some((b) => b.source === id)),
        perform: async (source): Promise<Performed> => {
          const binding = bound.find((b) => b.source === source) as typeof bound[number]
          const member = running.config.sources.find((m) => m.id === source) as Member
          const result = await call(member, binding.action, node.id)
          const entry = running.members.get(source)
          if (result.type === 'delta') { return { facts: rekeyed(factsOf(result.delta.upsertNodes ?? [], result.delta.upsertLinks ?? [], (id) => entry?.held.node(id)), running.rekey) } }
          return result.type === 'details' ? { details: result.details.sections } : { text: result.text }
        },
      })
    }

    const routed = this._memberActions(running.config).find(({ exposed }) => exposed.id === action.id)
    if (!routed) { throw new Error(`no action ${action.id}`) }
    const entry = running.members.get(routed.member.id)
    const result = await call(routed.member, routed.action.id, node.id)
    if (result.type !== 'delta') { return result }
    if (!viewer) { throw new Error('only a viewer can be shown what this finds') }
    const added = rekeyed(factsOf(result.delta.upsertNodes ?? [], result.delta.upsertLinks ?? [], (id) => entry?.held.node(id)), running.rekey)
    running.hub.addToOverlay(viewer, routed.member.id, added)
    running.hub.refresh()
    const count = added.entities.length
    return { type: 'message', text: `${count} ${count === 1 ? 'entity' : 'entities'} from ${this._label(running.config, routed.member.id)} added to your view only` }
  }
}
