import { ActionCaller, Asset, Gap, Link, Manifest, ManifestContext, Node, Ontology, OpenFeedRequest, Payload, SourceManifestSchema, checkParams, retained, RunIntentRequest } from '../../contract'
import { Dropped, upgradeManifest } from './legacy'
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

  // What each older manifest's profile set that contract 7 no longer reads, by oracle.
  private _dropped: Map<string, Dropped[]> = new Map()

  private _operatorOntology: Ontology | undefined

  private _systemOntology: Ontology | undefined

  // systemOntology: what Events Graph declares about the types of the sources it ships, beneath the operator's.
  constructor(views: ViewConfig = { overlays: {}, assets: catalogueOf() }, operatorOntology?: Ontology, systemOntology?: Ontology) {
    this._views = views
    this._operatorOntology = operatorOntology
    this._systemOntology = systemOntology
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

  // How many sources have a manifest the server could read, of all those registered.
  readiness(): { ready: number, total: number } {
    const entries = [...this._entries.values()]
    return { ready: entries.filter((entry) => entry.adapter.manifest() !== undefined).length, total: entries.length }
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

  // A source's manifest checked against the version it declares and translated to the current one. What an older
  // profile set is logged once per context and kept for the gap report.
  private _checked(adapter: OracleAdapter): Manifest | undefined {
    const raw = adapter.manifest()
    if (!raw) { return undefined }
    const checked = SourceManifestSchema.safeParse(raw)
    if (!checked.success) {
      const key = `${adapter.id}\u0000invalid`
      if (!this._reported.has(key)) { this._reported.add(key); logger.error({ oracle: adapter.id, issues: checked.error.issues }, 'sources: invalid manifest left out') }
      return undefined
    }
    const { manifest, dropped } = upgradeManifest(checked.data)
    this._dropped.set(manifest.oracle.id, dropped)
    dropped.forEach((entry) => {
      const key = `${adapter.id}\u0000${entry.context}\u0000dropped`
      if (this._reported.has(key)) { return }
      this._reported.add(key)
      logger.warn({ oracle: adapter.id, context: entry.context, dropped: dropped.filter((d) => d.context === entry.context).map((d) => `${d.channel} (${d.count})`) }, 'sources: an older manifest\'s encoding profile is not read; expression comes from meaning')
    })
    return manifest
  }

  // Sources that cannot be reached, and manifests outside the contract, are left out. Each lists only the fields
  // its field policy lets through, and the views that survive merging.
  private _sourceManifests(): Manifest[] {
    return [...this._entries.values()].flatMap(({ adapter, policy }) => {
      const manifest = this._checked(adapter)
      return manifest ? [withViews(effectiveManifest(manifest, policy.fieldPolicy), this._views, (where, problems) => this._report(where, problems))] : []
    })
  }

  // Presentation older manifests named that is no longer read, as gaps for the operator.
  droppedGaps(): Gap[] {
    return [...this._dropped].flatMap(([oracle, dropped]) => dropped.map((entry): Gap => ({ kind: 'dropped', of: 'presentation', oracle, ...entry })))
  }

  // One oracle's context with its field policy applied, read without listing every other oracle.
  servedContext(oracleId: string, contextId: string): ManifestContext | undefined {
    const entry = this._entries.get(oracleId.toLowerCase())
    const manifest = entry ? this._checked(entry.adapter) : undefined
    if (!entry || !manifest) { return undefined }
    return effectiveManifest(manifest, entry.policy.fieldPolicy).contexts.find((c) => c.id === contextId)
  }

  // The deployment's ontology over every source, with the operator's on top.
  ontology(): Ontology { return effectiveOntology(this._sourceManifests(), this._operatorOntology, this._systemOntology) }

  // What viewers read: each source's manifest with the effective ontology's labels, layer defaults and looks.
  listManifests(): Manifest[] {
    const manifests = this._sourceManifests()
    const ontology = effectiveOntology(manifests, this._operatorOntology, this._systemOntology)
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
      const manifest = this._checked(adapter)
      if (!manifest) { return }
      manifest.contexts.forEach((context) => {
        const withheld = withheldFields(context.fields, policy.fieldPolicy)
        if (withheld.node + withheld.link + withheld.activity === 0) { return }
        out[manifest.oracle.id] = { ...out[manifest.oracle.id], [context.id]: withheld }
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
    request: RunIntentRequest,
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
