import { Activity, DetailsDocument, Link, Node, Payload } from '../../../../contract'
import World from '../../../../compose/World'
import { deliverable } from '../../../../compose/IdentityTable'
import { mergeRulesOf } from '../../../../compose/ontology'
import { QUAKE_TYPE } from './ontology'
import { diffGraphs, isEmptyDelta } from '../../../../compose/translate/graph'
import { EventIdAnswer, QuakeApis } from './apis'
import { Identity, recordRef, resolveIdentity } from './identity'
import { FeedState, QUAKE, contributionOf, describeEntity, feedId, project } from './projection'
import { AGENCIES, AGENCY_LABEL, Agency, QuakeRecord } from './records'

export interface Timers {
  set(fn: () => void, ms: number): unknown
  clear(handle: unknown): void
}

export interface HubOptions {
  apis: QuakeApis
  now?: () => number
  timers?: Timers
  pollMs?: number
  // A viewer waits at most this long for both agencies before it gets whatever has arrived.
  readyTimeoutMs?: number
}

type Listener = (payload: Payload) => void

type Reason = 'poll' | 'nearby' | 'eventid' | 'connect'

type Graph = { nodes: Node[], links: Link[] }

type Announcement = Omit<Activity, 'id' | 'at'>

// Reports only one viewer asked for, merged over the shared world in a world of that viewer's own.
interface Overlay {
  records: Record<Agency, Map<string, QuakeRecord>>
  world: World
  identity: Identity
  graph: Graph
}

interface Viewer {
  listener: Listener
  ready: boolean
  overlay?: Overlay
}

const realTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>) }

const HOUR: number = 3600 * 1000
const RECENT_WINDOW_MS: number = 24 * HOUR
const NEARBY_WINDOW_MS: number = 30 * 24 * HOUR
const DETECTED_WITHIN_MS: number = 6 * HOUR
// EventID's defaults are tested above this magnitude; below it, the same rule runs here.
const EVENTID_MIN_MAGNITUDE: number = 4.5
const EVENTID_CONCURRENCY: number = 2
const EVENTID_RETRY_MS: number = 5 * 60 * 1000
// A "no counterpart" answer is asked again later: EMSC may not have catalogued a new event yet.
const EVENTID_NO_MATCH_TTL_MS: number = 10 * 60 * 1000
const MAX_NEARBY_RECORDS: number = 1000
const MAX_ACTIVITIES_PER_CHANGE: number = 30
const BACKLOG: number = 100

const emptyFeed = (connected: boolean): FeedState => ({ status: connected ? 'loading' : 'disconnected', connected, records: 0 })

const emptyRecords = (): Record<Agency, Map<string, QuakeRecord>> => ({ usgs: new Map(), emsc: new Map() })

const RULES = mergeRulesOf([QUAKE_TYPE], ['usgs', 'emsc'])

const mergedInto = (events: ReturnType<World['takeEvents']>): Map<string, string[]> => {
  const into = new Map<string, string[]>()
  events.forEach((event) => { if (event.type === 'merged' && event.entityType === QUAKE) { into.set(event.into, [...(into.get(event.into) ?? []), event.from]) } })
  return into
}

const ids = (graph: Graph): Set<string> => new Set(graph.nodes.map((node) => node.id))

const deltaOf = (previous: Graph, next: Graph, events: ReturnType<World['takeEvents']>, at: string): Payload => {
  const identity = deliverable(events, ids(previous), ids(next))
  return { type: 'delta', delta: diffGraphs(previous, next), ...(identity.length ? { identity } : {}), at }
}

const strength = (magnitude: number): number => Math.min(1, Math.max(0, (magnitude - 2.5) / 5.5))

/**
 * QuakeHub
 *
 * @description One world of earthquakes, shared by every open feed of the quakes context: USGS and EMSC polled
 *              once per process while anyone watches, their reports matched into one entity per earthquake under a
 *              stable id, and the result projected onto the contract's graph. What a viewer's own Nearby finds stays
 *              in that viewer's overlay. Viewers get a snapshot, then deltas and activities.
 */

export default class QuakeHub {

  private _apis           : QuakeApis

  private _now            : () => number

  private _timers         : Timers

  private _pollMs         : number

  private _readyTimeoutMs : number

  private _viewers        : Map<string, Viewer>                           = new Map()

  private _anonymous      : number                                        = 0

  private _ready          : boolean                                       = false

  private _generation     : number                                        = 0

  private _pollTimer      : unknown

  private _readyTimer     : unknown

  private _records        : Record<Agency, Map<string, QuakeRecord>>      = emptyRecords()

  private _polled         : Record<Agency, boolean>                       = { usgs: false, emsc: false }

  private _connected      : Record<Agency, boolean>                       = { usgs: true, emsc: true }

  private _feeds          : Record<Agency, FeedState>                     = { usgs: emptyFeed(true), emsc: emptyFeed(true) }

  private _answers        : Map<string, EventIdAnswer & { at: number }>   = new Map()

  private _asking         : Set<string>                                   = new Set()

  private _retryAfter     : Map<string, number>                           = new Map()

  private _world          : World                                         = new World(RULES)

  private _identity       : Identity                                      = { groups: [], matches: new Map() }

  private _graph          : Graph                                         = { nodes: [], links: [] }

  private _backlog        : Activity[]                                    = []

  private _activitySeq    : number                                        = 0

  constructor(options: HubOptions) {
    this._apis            = options.apis
    this._now             = options.now ?? Date.now
    this._timers          = options.timers ?? realTimers
    this._pollMs          = options.pollMs ?? 60000
    this._readyTimeoutMs  = options.readyTimeoutMs ?? 15000
  }

  get watching(): number { return this._viewers.size }

  // `key` names the viewer, so its actions find its overlay; one is made up when the caller has none.
  subscribe(listener: Listener, key: string = `anonymous:${++this._anonymous}`): () => void {
    const first = this.watching === 0
    const viewer: Viewer = { listener, ready: this._ready }
    this._viewers.set(key, viewer)
    listener(this._ready ? this._snapshot(viewer) : { type: 'progress', progress: 0 })
    if (first) { this._start() }
    return (): void => {
      if (this._viewers.get(key) !== viewer) { return }
      this._viewers.delete(key)
      if (this.watching === 0) { this._stop() }
    }
  }

  private _snapshot(viewer: Viewer): Payload {
    const graph = viewer.overlay?.graph ?? this._graph
    const ids = new Set(graph.nodes.map((node) => node.id))
    const activities = this._backlog.filter((activity) => activity.node !== undefined && ids.has(activity.node))
    return { type: 'snapshot', graph: { nodes: [...graph.nodes], links: [...graph.links] }, at: new Date(this._now()).toISOString(), ...(activities.length ? { activities } : {}) }
  }

  private _readyViewers(overlay?: boolean): Viewer[] {
    return [...this._viewers.values()].filter((viewer) => viewer.ready && (overlay === undefined || !!viewer.overlay === overlay))
  }

  private _start(): void {
    const generation = ++this._generation
    this._readyTimer = this._timers.set(() => { if (generation === this._generation) { this._markReady() } }, this._readyTimeoutMs)
    void this._poll(generation)
  }

  private _stop(): void {
    this._generation++
    this._timers.clear(this._pollTimer)
    this._timers.clear(this._readyTimer)
    this._ready = false
    this._records = emptyRecords()
    this._polled = { usgs: false, emsc: false }
    this._connected = { usgs: true, emsc: true }
    this._feeds = { usgs: emptyFeed(true), emsc: emptyFeed(true) }
    this._world = new World(RULES)
    this._identity = { groups: [], matches: new Map() }
    this._graph = { nodes: [], links: [] }
    this._backlog = []
    this._asking.clear()
  }

  private _markReady(): void {
    if (this._ready) { return }
    this._timers.clear(this._readyTimer)
    this._refresh('poll', false)
    this._ready = true
    this._viewers.forEach((viewer) => {
      if (viewer.ready) { return }
      viewer.ready = true
      viewer.listener(this._snapshot(viewer))
    })
  }

  private async _pollAgency(agency: Agency, generation: number): Promise<void> {
    try {
      const records = agency === 'usgs' ? await this._apis.usgsRecent() : await this._apis.emscRecent(this._now() - RECENT_WINDOW_MS)
      if (generation !== this._generation || !this._connected[agency]) { return }
      this._records[agency] = new Map(records.map((record) => [record.id, record]))
      this._feeds[agency] = { ...this._feeds[agency], status: 'live', lastPollAt: this._now(), lastError: undefined }
    } catch (err) {
      if (generation !== this._generation || !this._connected[agency]) { return }
      this._feeds[agency] = { ...this._feeds[agency], status: 'failed', lastPollAt: this._now(), lastError: (err as Error).message.slice(0, 300) }
      this._announceFailure(agency)
    } finally {
      if (generation === this._generation) { this._polled[agency] = true }
    }
  }

  private async _poll(generation: number, only?: Agency): Promise<void> {
    const agencies = AGENCIES.filter((agency) => this._connected[agency] && (!only || agency === only))
    await Promise.all(agencies.map((agency) => this._pollAgency(agency, generation)))
    if (generation !== this._generation) { return }
    if (!this._ready) {
      if (AGENCIES.every((agency) => !this._connected[agency] || this._polled[agency])) { this._markReady() } else { this._refresh('poll', false) }
    } else {
      this._refresh(only ? 'connect' : 'poll')
    }
    if (!only) {
      this._timers.clear(this._pollTimer)
      this._pollTimer = this._timers.set(() => { void this._poll(generation) }, this._pollMs)
    }
  }

  private _announceFailure(agency: Agency): void {
    if (this._ready) { this._emitActivity({ kind: 'FeedFailed', node: feedId(agency), label: `${AGENCY_LABEL[agency]}: ${this._feeds[agency].lastError}`.slice(0, 500) }, this._readyViewers(), true) }
  }

  private _reports(agency: Agency, overlay?: Overlay): QuakeRecord[] {
    if (!this._connected[agency]) { return [] }
    if (!overlay) { return [...this._records[agency].values()] }
    const all = new Map(overlay.records[agency])
    this._records[agency].forEach((record, id) => all.set(id, record))
    return [...all.values()]
  }

  // Recomputes the shared world from every report, tells viewers what changed, and recomputes each overlay over it.
  private _refresh(reason: Reason, announce: boolean = this._ready): number {

    const reports = { usgs: this._reports('usgs'), emsc: this._reports('emsc') }
    this._identity = resolveIdentity(reports.usgs, reports.emsc, this._validAnswers())

    AGENCIES.forEach((agency) => {
      this._feeds[agency] = { ...this._feeds[agency], records: reports[agency].length }
      if (this._connected[agency]) { this._world.set(agency, contributionOf(agency, reports[agency])) } else { this._world.retract(agency) }
    })
    this._world.identify(QUAKE, this._identity.groups)

    const previous = this._graph
    const events = this._world.takeEvents(), merged = mergedInto(events)
    this._graph = project(this._world, this._identity, this._feeds)
    const payload = deltaOf(previous, this._graph, events, new Date(this._now()).toISOString())
    let added = 0

    if (announce && payload.type === 'delta' && !isEmptyDelta(payload.delta)) {
      const viewers = this._readyViewers(false)
      viewers.forEach((viewer) => viewer.listener(payload))
      const announced = this._announce(reason, previous.nodes, this._graph, merged)
      announced.activities.forEach((activity) => this._emitActivity(activity, viewers, true))
      added = announced.added
    }

    this._readyViewers(true).forEach((viewer) => this._refreshOverlay(viewer, reason, announce))
    this._askEventId(reports.usgs)
    return added
  }

  private _refreshOverlay(viewer: Viewer, reason: Reason, announce: boolean): number {

    const overlay = viewer.overlay as Overlay
    const reports = { usgs: this._reports('usgs', overlay), emsc: this._reports('emsc', overlay) }
    overlay.identity = resolveIdentity(reports.usgs, reports.emsc, this._validAnswers())

    const overlayOnly = new Set<string>()
    AGENCIES.forEach((agency) => {
      if (this._connected[agency]) { overlay.world.set(agency, contributionOf(agency, reports[agency])) } else { overlay.world.retract(agency) }
      overlay.records[agency].forEach((record, id) => { if (!this._records[agency].has(id)) { overlayOnly.add(recordRef(record)) } })
    })
    overlay.world.identify(QUAKE, overlay.identity.groups)

    const previous = overlay.graph
    const events = overlay.world.takeEvents(), merged = mergedInto(events)
    overlay.graph = project(overlay.world, overlay.identity, this._feeds, { overlayOnly })
    const payload = deltaOf(previous, overlay.graph, events, new Date(this._now()).toISOString())
    if (!announce || (payload.type === 'delta' && isEmptyDelta(payload.delta))) { return 0 }

    viewer.listener(payload)
    const announced = this._announce(reason, previous.nodes, overlay.graph, merged)
    announced.activities.forEach((activity) => this._emitActivity(activity, [viewer], false))
    return announced.added
  }

  private _announce(reason: Reason, before: Node[], after: Graph, merged: ReadonlyMap<string, string[]>): { activities: Announcement[], added: number } {

    const was = new Map(before.map((node) => [node.id, node]))
    const activities: Announcement[] = []
    let added = 0
    const emit = (activity: Announcement): void => {
      if (activities.length < MAX_ACTIVITIES_PER_CHANGE) { activities.push(activity) }
    }

    after.nodes.filter((node) => node.kind === QUAKE).forEach((node) => {
      const old = was.get(node.id), magnitude = Number(node.attrs?.magnitude)
      const matched = merged.has(node.id) || (node.attrs?.lens === 'both' && old !== undefined && old.attrs?.lens !== 'both')
      if (!old) { added++ }
      if (matched) {
        emit({ kind: 'QuakeMerged', node: node.id, magnitude: strength(magnitude), label: `${node.label}: now one quake across ${node.attrs?.sources}` })
      } else if (!old && reason === 'nearby') {
        emit({ kind: 'QuakeFound', node: node.id, magnitude: strength(magnitude), label: `${node.label}: found by Nearby` })
      } else if (!old && reason === 'poll' && this._now() - Date.parse(String(node.attrs?.time)) < DETECTED_WITHIN_MS) {
        emit({ kind: 'QuakeDetected', node: node.id, magnitude: strength(magnitude), label: `${node.label} (${node.attrs?.sources})` })
      } else if (old) {
        const previous = Number(old.attrs?.magnitude)
        if (Number.isFinite(previous) && previous !== magnitude) {
          emit({ kind: 'QuakeRevised', node: node.id, magnitude: strength(magnitude), label: `${node.label}: magnitude ${previous} → ${magnitude}` })
        }
      }
    })

    return { activities, added }
  }

  // Shared activities are kept for the snapshots of later viewers; a viewer's own are not.
  private _emitActivity(activity: Announcement, viewers: Viewer[], shared: boolean): void {
    const full = { id: `quakes:${++this._activitySeq}`, at: new Date(this._now()).toISOString(), ...activity } as Activity
    if (shared) {
      this._backlog.push(full)
      if (this._backlog.length > BACKLOG) { this._backlog.shift() }
    }
    viewers.forEach((viewer) => viewer.listener({ type: 'activity', activity: full }))
  }

  private _validAnswers(): Map<string, EventIdAnswer> {
    const now = this._now(), valid = new Map<string, EventIdAnswer>()
    this._answers.forEach((answer, id) => {
      if (now - answer.at > NEARBY_WINDOW_MS) { this._answers.delete(id); return }
      if (answer.emscSourceId !== null || now - answer.at < EVENTID_NO_MATCH_TTL_MS) { valid.set(id, answer) }
    })
    return valid
  }

  private _askEventId(usgs: QuakeRecord[]): void {
    if (!this._connected.emsc || !this._connected.usgs) { return }
    const now = this._now(), valid = this._validAnswers(), generation = this._generation
    const wanted = usgs
      .filter((record) => record.magnitude >= EVENTID_MIN_MAGNITUDE && !valid.has(record.id) && !this._asking.has(record.id) && (this._retryAfter.get(record.id) ?? 0) <= now)
      .sort((a, b) => b.magnitude - a.magnitude)
      .slice(0, Math.max(0, EVENTID_CONCURRENCY - this._asking.size))
    wanted.forEach((record) => {
      this._asking.add(record.id)
      this._apis.eventIdForUsgs(record.id).then((answer) => {
        this._answers.set(record.id, { ...answer, at: this._now() })
        this._retryAfter.delete(record.id)
      }, () => {
        this._retryAfter.set(record.id, this._now() + EVENTID_RETRY_MS)
      }).finally(() => {
        this._asking.delete(record.id)
        if (generation === this._generation && this.watching > 0) { this._refresh('eventid') }
      })
    })
  }

  /**
   * setConnected
   *
   * @description An operator control. Disconnecting an agency retracts everything it contributed, for every viewer
   *              and from every overlay, and nothing else; reconnecting polls it again at once. This changes what
   *              Events Graph shows, never the agency's data.
   */

  setConnected(agency: Agency, connected: boolean): string {
    if (this._connected[agency] === connected) { return `${AGENCY_LABEL[agency]} is already ${connected ? 'connected' : 'disconnected'}` }
    this._connected[agency] = connected
    this._feeds[agency] = emptyFeed(connected)
    if (!connected) {
      this._records[agency] = new Map()
      this._viewers.forEach((viewer) => { viewer.overlay?.records[agency].clear() })
      this._refresh('connect')
      return `${AGENCY_LABEL[agency]} disconnected; its reports are retracted`
    }
    this._refresh('connect')
    if (this.watching > 0) { void this._poll(this._generation, agency) }
    return `${AGENCY_LABEL[agency]} reconnected; polling it now`
  }

  private _viewer(key: string | undefined): Viewer {
    const viewer = key === undefined ? undefined : this._viewers.get(key)
    if (!viewer?.ready) { throw new Error('this runs for a viewer with the quakes feed open') }
    return viewer
  }

  /**
   * nearby
   *
   * @description One intent, decomposed: the same FDSN radius query to every connected agency, each answer
   *              translated from that agency's idiom, then merged into the asking viewer's overlay. Other viewers'
   *              scenes do not change.
   */

  async nearby(id: string, radiusKm: number, key: string | undefined): Promise<string> {

    const viewer = this._viewer(key)
    const entity = (viewer.overlay?.world ?? this._world).entity(id)
    if (!entity || entity.type !== QUAKE) { throw new Error('Nearby runs on an earthquake') }
    const lat = Number(entity.props.lat), lon = Number(entity.props.lon)
    const agencies = AGENCIES.filter((agency) => this._connected[agency])
    if (!agencies.length) { throw new Error('no agency is connected') }

    const generation = this._generation
    this._emitActivity({ kind: 'NearbyRequested', node: id, label: `Nearby ${radiusKm} km: asking ${agencies.map((a) => AGENCY_LABEL[a]).join(' and ')}` }, [viewer], false)

    const query = { lat, lon, radiusKm, since: this._now() - NEARBY_WINDOW_MS }
    const results = await Promise.allSettled(agencies.map((agency) => agency === 'usgs' ? this._apis.usgsNearby(query) : this._apis.emscNearby(query)))
    if (generation !== this._generation || this._viewers.get(key as string) !== viewer) { throw new Error('the quakes feed closed while Nearby ran') }

    const overlay = viewer.overlay ??= { records: emptyRecords(), world: new World(RULES, this._world.identity.clone()), identity: this._identity, graph: this._graph }
    const steps: string[] = []
    results.forEach((result, i) => {
      const agency = agencies[i]
      if (result.status === 'rejected') { steps.push(`${AGENCY_LABEL[agency]} failed (${(result.reason as Error).message})`); return }
      if (!this._connected[agency]) { steps.push(`${AGENCY_LABEL[agency]} disconnected meanwhile`); return }
      const records = overlay.records[agency]
      result.value.forEach((record) => records.set(record.id, record))
      while (records.size > MAX_NEARBY_RECORDS) { records.delete(records.keys().next().value as string) }
      steps.push(`${AGENCY_LABEL[agency]} ${result.value.length}`)
    })

    const added = this._refreshOverlay(viewer, 'nearby', true)
    const failed = results.some((result) => result.status === 'rejected')
    const text = `Nearby (${radiusKm} km, 30 days): ${steps.join(', ')}; ${added === 1 ? '1 quake' : `${added} quakes`} new to your scene`
    if (overlay.world.entity(id)) { this._emitActivity({ kind: failed ? 'NearbyPartial' : 'NearbyCompleted', node: id, label: text }, [viewer], false) }
    return text
  }

  describe(id: string, key?: string): DetailsDocument {
    const overlay = key === undefined ? undefined : this._viewers.get(key)?.overlay
    return overlay ? describeEntity(overlay.world, overlay.identity, this._feeds, id) : describeEntity(this._world, this._identity, this._feeds, id)
  }
}
