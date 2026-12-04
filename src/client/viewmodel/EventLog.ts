import { Activity, Node, Ontology, retained } from '../../contract'
import { Scheduler, Store, createStore, createThrottle, realScheduler } from './store'
import { EntityRef, refKey } from './refs'

export interface FieldChange {
  key: string
  from: unknown
  to: unknown
}

const COMPARED: Array<keyof Node> = ['label', 'kind', 'group', 'val', 'color', 'icon', 'desc', 'url']

// What changed between two versions of a node: its top-level fields and each attrs key.
export const fieldChanges = (before: Readonly<Node>, after: Readonly<Node>): FieldChange[] => {
  const changes: FieldChange[] = []
  COMPARED.forEach((key) => { if (before[key] !== after[key]) { changes.push({ key, from: before[key], to: after[key] }) } })
  const keys = new Set([...Object.keys(before.attrs || {}), ...Object.keys(after.attrs || {})])
  keys.forEach((key) => {
    const from = before.attrs?.[key], to = after.attrs?.[key]
    if (from !== to) { changes.push({ key: 'attrs.' + key, from, to }) }
  })
  return changes
}

export type LogEntry =
  | { n: number, at: number, type: 'activity', activity: Activity, error: boolean }
  | { n: number, at: number, type: 'added' | 'removed', node: string, label?: string }
  | { n: number, at: number, type: 'changed', node: string, label?: string, changes: FieldChange[] }
  // A read's text answer, kept after its note has gone; no target means the read was on the whole scene.
  | { n: number, at: number, type: 'message', intent: string, label: string, target?: EntityRef, text: string, by: MessageBy }

export type MessageBy = 'viewer' | 'assistant' | 'lesson'

export interface EventLogState {
  // Newest last.
  entries: LogEntry[]
  total: number
  // Activities per second over the last few seconds.
  rate: number
  errors60s: number
  paused: boolean
  // Entries that arrived while paused.
  unseen: number
  version: number
}

export interface EntityActivity {
  // Activity counts by kind over the last 60 seconds.
  counts: Record<string, number>
  errors60s: number
  // Mean magnitude by kind over the last 60 seconds.
  means: Record<string, number>
  // Mean of each numeric activity attr over the last 60 seconds.
  fieldMeans: Record<string, number>
}

export interface Updated {
  at: number
  basis: 'source' | 'received'
}

export interface LogQuery {
  // A refKey: 'node:<id>' or 'link:<source>→<target>'.
  key?: string
  kind?: string
  type?: LogEntry['type']
  errors?: boolean
  seconds?: number
  limit: number
}

export interface LogAnswer {
  matched: number
  rows: LogEntry[]
  byKind: Record<string, number>
  kinds: Record<string, number>
  held: number
  oldestAt?: number
}

export const LOG_SIZE: number = 500

const WINDOW_S: number = 60,
      RATE_S: number = 5,
      PUBLISH_MS: number = 250

// Per-second counts over a sliding minute. Buckets older than the window are zeroed lazily.
class Buckets {

  readonly counts = new Float64Array(WINDOW_S)

  private _second: number = -Infinity

  advance(second: number): void {
    if (second <= this._second) { return }
    const gap = Math.min(WINDOW_S, second - this._second)
    for (let i = 1; i <= gap; i++) { this.counts[(this._second + i) % WINDOW_S] = 0 }
    this._second = second
  }

  add(second: number, by: number = 1): void {
    this.advance(second)
    this.counts[second % WINDOW_S] += by
  }

  sum(second: number, seconds: number = WINDOW_S): number {
    this.advance(second)
    let total = 0
    for (let i = 0; i < seconds; i++) { total += this.counts[(((second - i) % WINDOW_S) + WINDOW_S) % WINDOW_S] }
    return total
  }
}

interface EntityStats {
  kinds: Map<string, { count: Buckets, magnitude: Buckets }>
  fields: Map<string, { count: Buckets, sum: Buckets }>
  errors: Buckets
}

const entityKeys = (activity: Activity): string[] =>
  activity.node !== undefined ? ['node:' + activity.node] : ['node:' + activity.source, 'node:' + activity.target, `link:${activity.source}→${activity.target}`]

const entryKeys = (entry: LogEntry): string[] =>
  entry.type === 'activity' ? entityKeys(entry.activity) : entry.type === 'message' ? (entry.target ? [refKey(entry.target)] : []) : ['node:' + entry.node]

// The entity an entry is about, if it is about one.
export const entryRef = (entry: LogEntry): EntityRef | undefined => {
  if (entry.type === 'message') { return entry.target }
  if (entry.type !== 'activity') { return { node: entry.node } }
  const a = entry.activity
  return a.node !== undefined ? { node: a.node } : { link: { source: a.source as string, target: a.target as string } }
}

/**
 * EventLog
 *
 * @description What arrived, kept after the scene has drawn it: a ring of the last LOG_SIZE entries, and per-entity
 *              counts in one-second buckets so per-node stats do not depend on how long the ring is at high rates.
 *              Publishes at most four times a second.
 */

export default class EventLog {

  readonly store: Store<EventLogState>

  private _ring: LogEntry[] = []

  private _n: number = 0

  private _paused: boolean = false

  private _pausedAt: number = 0

  private _all: Buckets = new Buckets()

  private _errors: Buckets = new Buckets()

  private _entities: Map<string, EntityStats> = new Map()

  private _scheduler: Scheduler

  private _throttle: ReturnType<typeof createThrottle>

  private _isError: (activity: Activity) => boolean

  private _version: number = 0

  private _updated: Map<string, Updated> = new Map()

  private _ontology: Ontology | undefined

  constructor(options: { scheduler?: Scheduler, isError?: (activity: Activity) => boolean } = {}) {
    this._scheduler = options.scheduler || realScheduler
    this._isError = options.isError || ((activity) => activity.outcome === 'error')
    this.store = createStore<EventLogState>(this._snapshot())
    this._throttle = createThrottle(() => this.store.set(this._snapshot()), PUBLISH_MS, this._scheduler)
  }

  private _second(): number { return Math.floor(this._scheduler.now() / 1000) }

  private _snapshot(): EventLogState {
    const second = this._second()
    const entries = this._paused ? this._ring.filter((entry) => entry.n <= this._pausedAt) : [...this._ring]
    return {
      entries,
      total: this._n,
      rate: this._all.sum(second, RATE_S) / RATE_S,
      errors60s: this._errors.sum(second),
      paused: this._paused,
      unseen: this._paused ? this._n - this._pausedAt : 0,
      version: ++this._version,
    }
  }

  private _push(entry: LogEntry): void {
    this._ring.push(entry)
    if (this._ring.length > LOG_SIZE) { this._ring.shift() }
    this._prune()
    this._throttle.mark()
  }

  // Activities beyond what their occurrence types retain leave the log; nothing else does.
  private _prune(): void {
    if (!this._ontology?.occurrences?.some((type) => type.retain)) { return }
    const kept = retained(this._ring, this._ontology, this._scheduler.now(), (entry) => entry.type === 'activity' ? { kind: entry.activity.kind, at: entry.at } : undefined)
    if (kept.length !== this._ring.length) { this._ring = kept; this._throttle.mark() }
  }

  setRetention(ontology: Ontology | undefined): void {
    this._ontology = ontology
    this._prune()
  }

  // When each node last changed: the source's time when the payload carried one, else when the viewer received it.
  touch(ids: Iterable<string>, sourceAt?: string): void {
    const parsed = sourceAt ? Date.parse(sourceAt) : NaN
    const updated: Updated = Number.isNaN(parsed) ? { at: this._scheduler.now(), basis: 'received' } : { at: parsed, basis: 'source' }
    for (const id of ids) { this._updated.set(id, updated) }
  }

  updatedAt(id: string): Updated | undefined { return this._updated.get(id) }

  setErrorTest(isError: (activity: Activity) => boolean): void { this._isError = isError }

  // `atMs` places an activity from a snapshot's backlog at its own time rather than now.
  activity(activity: Activity, atMs?: number): void {
    const now = this._scheduler.now()
    const at = atMs !== undefined && Number.isFinite(atMs) ? Math.min(atMs, now) : now
    const second = Math.floor(at / 1000), error = this._isError(activity)
    if (this._second() - second >= WINDOW_S) {
      this._push({ n: ++this._n, at, type: 'activity', activity, error })
      return
    }
    this._all.add(second)
    if (error) { this._errors.add(second) }
    entityKeys(activity).forEach((key) => {
      let stats = this._entities.get(key)
      if (!stats) { stats = { kinds: new Map(), fields: new Map(), errors: new Buckets() }; this._entities.set(key, stats) }
      let kind = stats.kinds.get(activity.kind)
      if (!kind) { kind = { count: new Buckets(), magnitude: new Buckets() }; stats.kinds.set(activity.kind, kind) }
      kind.count.add(second)
      if (activity.magnitude !== undefined) { kind.magnitude.add(second, activity.magnitude) }
      if (error) { stats.errors.add(second) }
      Object.entries(activity.attrs || {}).forEach(([field, value]) => {
        if (typeof value !== 'number' || !Number.isFinite(value)) { return }
        let sums = stats?.fields.get(field)
        if (!sums) { sums = { count: new Buckets(), sum: new Buckets() }; stats?.fields.set(field, sums) }
        sums.count.add(second)
        sums.sum.add(second, value)
      })
    })
    this._push({ n: ++this._n, at, type: 'activity', activity, error })
  }

  added(node: string, label?: string): void { this._push({ n: ++this._n, at: this._scheduler.now(), type: 'added', node, label }) }

  removed(node: string, label?: string): void {
    this._updated.delete(node)
    ;[...this._entities.keys()].filter((key) => key === 'node:' + node || key.startsWith(`link:${node}→`) || key.endsWith(`→${node}`))
      .forEach((key) => this._entities.delete(key))
    this._push({ n: ++this._n, at: this._scheduler.now(), type: 'removed', node, label })
  }

  changed(node: string, changes: FieldChange[], label?: string): void {
    if (!changes.length) { return }
    this._push({ n: ++this._n, at: this._scheduler.now(), type: 'changed', node, label, changes })
  }

  message(message: { intent: string, label: string, target?: EntityRef, text: string, by: MessageBy }): void {
    this._push({ n: ++this._n, at: this._scheduler.now(), type: 'message', ...message })
  }

  // `key` is a refKey: 'node:<id>' or 'link:<source>→<target>'.
  entity(key: string): EntityActivity {
    const stats = this._entities.get(key), second = this._second()
    const counts: Record<string, number> = {}, means: Record<string, number> = {}
    stats?.kinds.forEach(({ count, magnitude }, kind) => {
      const n = count.sum(second)
      if (n > 0) { counts[kind] = n; const total = magnitude.sum(second); if (total) { means[kind] = total / n } }
    })
    const fieldMeans: Record<string, number> = {}
    stats?.fields.forEach(({ count, sum }, field) => {
      const n = count.sum(second)
      if (n > 0) { fieldMeans[field] = sum.sum(second) / n }
    })
    return { counts, errors60s: stats ? stats.errors.sum(second) : 0, means, fieldMeans }
  }

  // Errors in the last minute for one entity, without building its full summary.
  errors60s(key: string): number {
    const stats = this._entities.get(key)
    return stats ? stats.errors.sum(this._second()) : 0
  }

  // Entries matching every filter given, newest first, with how many matched and their activities by kind. `kinds`
  // counts every activity in the log, so a reader whose kind matched nothing can see which kinds there are.
  query(query: LogQuery): LogAnswer {
    const since = query.seconds !== undefined ? this._scheduler.now() - query.seconds * 1000 : -Infinity
    const byKind: Record<string, number> = {}, inLog: Record<string, number> = {}
    const rows: LogEntry[] = []
    let matched = 0
    for (let i = this._ring.length - 1; i >= 0; i--) {
      const entry = this._ring[i]
      if (entry.type === 'activity') { inLog[entry.activity.kind] = (inLog[entry.activity.kind] ?? 0) + 1 }
      if (entry.at < since) { continue }
      if (query.type && entry.type !== query.type) { continue }
      if (query.kind !== undefined && (entry.type !== 'activity' || entry.activity.kind !== query.kind)) { continue }
      if (query.errors && (entry.type !== 'activity' || !entry.error)) { continue }
      if (query.key && !entryKeys(entry).includes(query.key)) { continue }
      matched++
      if (entry.type === 'activity') { byKind[entry.activity.kind] = (byKind[entry.activity.kind] ?? 0) + 1 }
      if (rows.length < query.limit) { rows.push(entry) }
    }
    return { matched, rows, byKind, kinds: inLog, held: this._ring.length, ...(this._ring.length ? { oldestAt: this._ring[0].at } : {}) }
  }

  // The most recent entries that touch an entity, newest first.
  recent(key: string, limit: number = 10): LogEntry[] {
    const out: LogEntry[] = []
    for (let i = this._ring.length - 1; i >= 0 && out.length < limit; i--) {
      const entry = this._ring[i]
      if (entryKeys(entry).includes(key)) { out.push(entry) }
    }
    return out
  }

  pause(paused: boolean): void {
    if (paused === this._paused) { return }
    this._paused = paused
    this._pausedAt = this._n
    this._throttle.flush()
  }

  reset(): void {
    this._ring = []
    this._updated.clear()
    this._entities.clear()
    this._all = new Buckets()
    this._errors = new Buckets()
    this._paused = false
    this._throttle.flush()
  }

  // Recomputes rates as time passes even when nothing arrives.
  tick(): void {
    this._prune()
    this._throttle.mark()
  }

  dispose(): void { this._throttle.dispose() }
}
