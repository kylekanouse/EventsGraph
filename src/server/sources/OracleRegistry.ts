import { ActionCaller, Asset, Link, Manifest, ManifestContext, ManifestSchema, Node, Ontology, OpenFeedRequest, Payload, RunActionRequest, checkParams, retained } from '../../contract'
import { effectiveOntology } from '../../compose/ontology'
import { PreparedAction, prepareAction } from './actions'
import ControlGate, { ControlCaller } from './controls'
import { logger } from '../platform/logger'
import { BoundaryReport, DEFAULT_POLICY, SourcePolicy, openThroughBoundary } from './boundary'
import { ViewConfig, Withheld, effectiveManifest, withOntology, withViews, withheldFields } from './effectiveManifest'
import { catalogueOf } from './catalogue'
import { Close, ControlDescriptor, OracleAdapter, Subscriber } from './OracleAdapter'

export interface PreparedFeed {
  start(sink: (payload: Payload) => void, report?: BoundaryReport, subscriber?: Subscriber): Promise<Close>
}

interface Entry {
  adapter: OracleAdapter
  policy: SourcePolicy
  lastRefreshAt: number
}

/**
 * OracleRegistry
 *
 * @description Every oracle Events Graph can open, under unique ids. Opening a feed resolves the context, checks
 *              its params against the manifest, and passes every payload through the feed boundary.
 */

export default class OracleRegistry {

  private _entries: Map<string, Entry> = new Map()

  private _controls: ControlGate = new ControlGate()

  private _views: ViewConfig

  private _reported: Set<string> = new Set()

  private _operatorOntology: Ontology | undefined

  constructor(views: ViewConfig = { overlays: {}, assets: catalogueOf() }, operatorOntology?: Ontology) {
    this._views = views
    this._operatorOntology = operatorOntology
  }

  // The asset catalogue views may name.
  assets(): Asset[] { return this._views.assets }

  // Each problem once, however often the manifests are listed.
  private _report(where: string, problems: string[]): void {
    const key = `${where}: ${problems.join('; ')}`
    if (this._reported.has(key)) { return }
    this._reported.add(key)
    logger.error({ view: where, problems }, 'sources: view left out')
  }

  // An id already taken is refused, so a configured source cannot shadow another.
  register(adapter: OracleAdapter, policy: SourcePolicy = DEFAULT_POLICY): boolean {
    if (this._entries.has(adapter.id)) {
      logger.error({ oracle: adapter.id }, 'sources: id already taken, source ignored')
      return false
    }
    this._entries.set(adapter.id, { adapter, policy, lastRefreshAt: 0 })
    return true
  }

  ids(): string[] { return [...this._entries.keys()] }

  private async _refresh(entry: Entry): Promise<void> {
    if (!entry.adapter.refresh) { return }
    entry.lastRefreshAt = Date.now()
    await entry.adapter.refresh()
  }

  refreshAll(): Promise<void> {
    return Promise.all([...this._entries.values()].map((entry) => this._refresh(entry))).then(() => undefined)
  }

  // Retries sources that were unreachable, at most once per interval, so one started after Events Graph appears.
  async refreshUnavailable(minIntervalMs: number = 10000): Promise<void> {
    const now = Date.now()
    await Promise.all([...this._entries.values()]
      .filter((entry) => entry.adapter.manifest() === undefined && now - entry.lastRefreshAt >= minIntervalMs)
      .map((entry) => this._refresh(entry)))
  }

  // Sources that cannot be reached, and manifests outside the contract, are left out. Each lists only the fields
  // its field policy lets through, and the views that survive merging.
  private _sourceManifests(): Manifest[] {
    return [...this._entries.values()].flatMap(({ adapter, policy }) => {
      const manifest = adapter.manifest()
      if (!manifest) { return [] }
      const checked = ManifestSchema.safeParse(manifest)
      if (!checked.success) {
        logger.error({ oracle: adapter.id, issues: checked.error.issues }, 'sources: invalid manifest left out')
        return []
      }
      return [withViews(effectiveManifest(checked.data, policy.fieldPolicy), this._views, (where, problems) => this._report(where, problems))]
    })
  }

  // One oracle's context with its field policy applied, read without listing every other oracle.
  servedContext(oracleId: string, contextId: string): ManifestContext | undefined {
    const entry = this._entries.get(oracleId.toLowerCase())
    const checked = entry ? ManifestSchema.safeParse(entry.adapter.manifest()) : undefined
    if (!entry || !checked?.success) { return undefined }
    return effectiveManifest(checked.data, entry.policy.fieldPolicy).contexts.find((c) => c.id === contextId)
  }

  // The deployment's ontology over every source, with the operator's on top.
  ontology(): Ontology { return effectiveOntology(this._sourceManifests(), this._operatorOntology) }

  // What viewers read: each source's manifest with the effective ontology's labels, layer defaults and looks.
  listManifests(): Manifest[] {
    const manifests = this._sourceManifests()
    const ontology = effectiveOntology(manifests, this._operatorOntology)
    return manifests.map((manifest) => withOntology(manifest, ontology))
  }

  async manifests(): Promise<Manifest[]> {
    await this.refreshUnavailable()
    return this.listManifests()
  }

  // Declared fields the field policy keeps from viewers, per oracle and context. Only contexts that withhold any.
  withheld(): Record<string, Record<string, Withheld>> {
    const out: Record<string, Record<string, Withheld>> = {}
    this._entries.forEach(({ adapter, policy }) => {
      const checked = ManifestSchema.safeParse(adapter.manifest())
      if (!checked.success) { return }
      checked.data.contexts.forEach((context) => {
        const withheld = withheldFields(context.fields, policy.fieldPolicy)
        if (withheld.node + withheld.link + withheld.activity === 0) { return }
        out[checked.data.oracle.id] = { ...out[checked.data.oracle.id], [context.id]: withheld }
      })
    })
    return out
  }

  // Throws when the oracle or context is unknown or the params break the context's schema; nothing is opened then.
  async prepare(request: OpenFeedRequest): Promise<PreparedFeed> {

    const id = request.oracle.toLowerCase()
    const entry = this._entries.get(id)
    if (!entry) { throw new Error(`Unable to find oracle ${id}`) }

    if (!entry.adapter.manifest()) { await this._refresh(entry) }
    const context = entry.adapter.manifest()?.contexts.find((c) => c.id === request.context)
    if (!context) { throw new Error(`${id} has no context ${request.context}`) }

    const params = checkParams(context.params, request.params || {})
    if (!params.ok) { throw new Error(params.reason) }

    const ontology = this.ontology()
    // A snapshot's backlog keeps only what its occurrence types retain.
    const retaining = (sink: (payload: Payload) => void) => (payload: Payload): void => sink(payload.type === 'snapshot' && payload.activities
      ? { ...payload, activities: retained(payload.activities, ontology, Date.now(), (activity) => ({ kind: activity.kind, at: Date.parse(activity.at) })) }
      : payload)
    return { start: (sink, report, subscriber) => openThroughBoundary(id, entry.adapter, context, params.params, entry.policy, retaining(sink), report, subscriber) }
  }

  // The session's ActionRunner port: resolves the oracle and its served context, then hands over to the broker.
  async prepareAction(
    context: { oracleId: string, contextId: string },
    request: RunActionRequest,
    target: Node | Link | undefined,
    caller: { session: string, by: ActionCaller },
  ): Promise<PreparedAction> {
    const id = context.oracleId.toLowerCase()
    const entry = this._entries.get(id)
    if (!entry) { throw new Error(`Unable to find oracle ${id}`) }
    const served = this.listManifests().find((m) => m.oracle.id === entry.adapter.id)?.contexts.find((c) => c.id === context.contextId)
    if (!served) { throw new Error(`${id} has no context ${context.contextId}`) }
    return prepareAction({ oracleId: id, adapter: entry.adapter, policy: entry.policy, context: served, request, target, caller })
  }

  // Every context's operator controls, for the operator only.
  listControls(): Array<{ oracle: string, context: string, controls: ControlDescriptor[] }> {
    return [...this._entries.values()].flatMap(({ adapter }) => (adapter.manifest()?.contexts ?? []).flatMap((context) => {
      const controls = adapter.controls?.(context) ?? []
      return controls.length ? [{ oracle: adapter.id, context: context.id, controls }] : []
    }))
  }

  async runControl(oracleId: string, contextId: string, control: string, params: unknown, caller: ControlCaller): Promise<string> {
    const id = oracleId.toLowerCase()
    const entry = this._entries.get(id)
    if (!entry) { throw new Error(`Unable to find oracle ${id}`) }
    const context = entry.adapter.manifest()?.contexts.find((c) => c.id === contextId)
    if (!context) { throw new Error(`${id} has no context ${contextId}`) }
    return this._controls.run({ oracleId: id, adapter: entry.adapter, context, control, params, caller })
  }

  async open(request: OpenFeedRequest, sink: (payload: Payload) => void): Promise<Close> {
    return (await this.prepare(request)).start(sink)
  }
}
