import type { SceneReader } from './SceneReader'
import type { EntityDetails } from './EntityDetails'
import type { FindResult } from './find'
import type { LayerState } from './Layers'
import type { LogAnswer, LogEntry, LogQuery } from './EventLog'
import type Semantics from './Semantics'
import { EntityRef, isNodeRef } from './refs'

export type CommandAnswer = { ok: true, [key: string]: unknown } | { ok: false, reason: string }

type Point = [number, number, number]

export interface CameraState {
  position: Point
  forward: Point
  bounds?: { centre: Point, radius: number }
}

export type FieldValue = string | number | boolean

export interface LayerChange {
  show?: string[]
  hide?: string[]
  solo?: string
}

export interface SceneQuery {
  kind: string
  where?: Record<string, FieldValue>
  sort?: string
  order?: 'asc' | 'desc'
  limit?: number
}

export interface SceneRow {
  ref: EntityRef
  title: string
  kind?: string
  values: Array<{ key: string, label: string, value: string, unit?: string }>
}

export interface SceneQueryAnswer {
  total: number
  rows: SceneRow[]
  // A sort or filter key no node of the kind has, and the keys they do have.
  unknownField?: { key: string, fields: string[] }
}

// What a view change alters, kept so the change can be undone.
export interface ViewSnapshot {
  selected?: EntityRef
  details: boolean
  layers: LayerState
  view?: string
}

/**
 * SceneCommands
 *
 * @description What an agent or the assistant may ask of the scene: the same things the viewer can do in the HUD.
 *              The composition root implements it; AgentControl and the assistant's tools use it.
 */

export interface SceneCommands {
  // An id, or an exact label only one node has.
  resolveNode(nameOrId: string): { ok: true, ref: EntityRef } | { ok: false, reason: string }
  exists(ref: EntityRef): boolean
  focus(ref: EntityRef): CommandAnswer
  filterKinds(kinds: string[] | null): { shown: number, hidden: number }
  chooseView(id: string): CommandAnswer
  // Shows, hides or solos layers by id; ids the scene does not have are named in the refusal, and the rest apply.
  setLayers(change: LayerChange): CommandAnswer
  home(): void
  // Where the camera is, where it looks, and where it may be put; undefined before anything is drawn.
  camera(): CameraState | undefined
  // Puts the desktop camera at a pose clamped to the bounds, keeping home where it was.
  setCamera(pose: { position: Point, target: Point }): CommandAnswer
  describeScene(options: { kind?: string, limit?: number }): Record<string, unknown>
  details(ref: EntityRef): EntityDetails | undefined
  find(query: string, limit?: number): FindResult[]
  queryScene(query: SceneQuery): SceneQueryAnswer
  events(query: LogQuery): LogAnswer
  snapshot(): ViewSnapshot
  restore(snapshot: ViewSnapshot): void
}

// Control characters removed and cut to `max`, so source text stays data of bounded size.
const isControl = (code: number): boolean => code < 32 || (code >= 127 && code < 160) || code === 0x2028 || code === 0x2029

export const clean = (text: unknown, max: number): string => {
  const plain = [...String(text ?? '')].map((char) => isControl(char.codePointAt(0) as number) ? ' ' : char).join('').replace(/ {2,}/g, ' ').trim()
  return plain.length > max ? plain.slice(0, max - 1) + '…' : plain
}

export interface CompactLimits {
  text: number
  connections: number
  recent: number
}

const COMPACT: CompactLimits = { text: 500, connections: 10, recent: 10 }

const describeEntry = (entry: EntityDetails['activity']['recent'][number]): string => {
  if (entry.type === 'activity') { return `${entry.activity.kind}${entry.error ? ' (error)' : ''}` }
  if (entry.type === 'changed') { return `changed ${entry.changes.map((change) => change.key).join(', ')}` }
  if (entry.type === 'message') { return `${entry.label}: ${entry.text}` }
  return entry.type
}

// The details panel as compact JSON-safe data: fields with values only, a few connections and recent entries, and
// entities named by `name`, so a reader of it can refer back to them.
export const compactDetails = (details: EntityDetails, name: (ref: EntityRef) => string, limits: CompactLimits = COMPACT): Record<string, unknown> => {
  const fields = [...details.summary, ...details.fields].filter((field) => field.value !== undefined && field.value !== null && field.value !== '')
  return {
    entity: name(details.ref),
    title: clean(details.header.title, limits.text),
    ...(details.header.kind ? { kind: details.header.kind, kindLabel: clean(details.header.kindLabel, 100) } : {}),
    ...(details.header.health ? { health: details.header.health } : {}),
    ...(details.removed ? { removed: true } : {}),
    ...(details.description ? { description: clean(details.description, limits.text) } : {}),
    fields: fields.map((field) => ({ key: field.key, label: clean(field.label, 100), value: clean(field.display, limits.text), ...(field.unit ? { unit: field.unit } : {}) })),
    connections: details.connections.slice(0, limits.connections).map((connection) => ({
      entity: name(connection.ref), title: clean(connection.title, limits.text), relation: clean(connection.phrase, 100), direction: connection.direction,
      ...(connection.requests60s ? { activity60s: connection.requests60s } : {}),
    })),
    ...(details.connections.length > limits.connections ? { moreConnections: details.connections.length - limits.connections } : {}),
    activity: {
      counts: details.activity.counts,
      errors60s: details.activity.errors60s,
      recent: details.activity.recent.slice(-limits.recent).map((entry) => ({ at: new Date(entry.at).toISOString(), what: clean(describeEntry(entry), 200) })),
    },
    actions: details.actions.filter((action) => action.effect === 'read').map((action) => ({ id: action.id, label: clean(action.label, 100) })),
  }
}

const ATTRS_MAX: number = 8

const counted = (counts: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(counts).slice(0, 30).map(([kind, n]) => [clean(kind, 100), n]))

const shortValue = (value: unknown): unknown => typeof value === 'number' || typeof value === 'boolean' || value === null ? value : clean(typeof value === 'string' ? value : JSON.stringify(value), 120)

const secondsBefore = (now: number, at: number): number => Math.max(0, Math.round((now - at) / 1000))

const logRow = (entry: LogEntry, now: number, name: (ref: EntityRef) => string): Record<string, unknown> => {
  const when = { at: new Date(entry.at).toISOString(), secondsAgo: secondsBefore(now, entry.at) }
  if (entry.type === 'message') {
    return { ...when, type: 'message', read: clean(entry.intent, 100), ...(entry.target ? { entity: name(entry.target) } : {}), text: clean(entry.text, 500), by: entry.by }
  }
  if (entry.type !== 'activity') {
    return {
      ...when, type: entry.type, entity: name({ node: entry.node }),
      ...(entry.label ? { label: clean(entry.label, 200) } : {}),
      ...(entry.type === 'changed' ? { changes: entry.changes.slice(0, ATTRS_MAX).map((change) => ({ key: clean(change.key, 100), from: shortValue(change.from), to: shortValue(change.to) })) } : {}),
    }
  }
  const a = entry.activity
  const entities = a.node !== undefined
    ? { entity: name({ node: a.node }) }
    : { from: name({ node: a.source as string }), to: name({ node: a.target as string }), link: name({ link: { source: a.source as string, target: a.target as string } }) }
  const attrs = Object.entries(a.attrs ?? {}).slice(0, ATTRS_MAX)
  return {
    ...when, type: 'activity', kind: clean(a.kind, 100), ...entities,
    ...(entry.error ? { error: true } : {}),
    ...(a.magnitude !== undefined ? { magnitude: a.magnitude } : {}),
    ...(a.label ? { label: clean(a.label, 200) } : {}),
    ...(attrs.length ? { attrs: Object.fromEntries(attrs.map(([k, v]) => [clean(k, 100), shortValue(v)])) } : {}),
  }
}

// The event log's answer as compact JSON-safe data with entities named by `name`; when the asked kind is not in the
// log, the kinds that are, so a reader can ask again.
export const compactEvents = (answer: LogAnswer, kind: string | undefined, now: number, name: (ref: EntityRef) => string): { entries: Array<Record<string, unknown>>, [key: string]: unknown } => ({
  matched: answer.matched, held: answer.held,
  ...(answer.oldestAt !== undefined ? { oldestSecondsAgo: secondsBefore(now, answer.oldestAt) } : {}),
  byKind: counted(answer.byKind),
  ...(kind !== undefined && !answer.kinds[kind] ? { kindsInLog: counted(answer.kinds) } : {}),
  entries: answer.rows.map((entry) => logRow(entry, now, name)),
})

const sameValue = (actual: unknown, wanted: FieldValue): boolean =>
  actual === wanted || (typeof actual === 'string' && typeof wanted === 'string' && actual.toLowerCase() === wanted.toLowerCase())
  || (typeof actual === 'number' && typeof wanted === 'string' && String(actual) === wanted)

const compareValues = (a: unknown, b: unknown): number => {
  if (a === undefined || a === null) { return b === undefined || b === null ? 0 : 1 }
  if (b === undefined || b === null) { return -1 }
  if (typeof a === 'number' && typeof b === 'number') { return a - b }
  return String(a).localeCompare(String(b), undefined, { numeric: true })
}

const ROWS_MAX: number = 50

// Nodes of a kind, filtered by field values and sorted by a field; entities without the sort field come last.
export const queryScene = (reader: Pick<SceneReader, 'nodes' | 'record'>, semantics: Pick<Semantics, 'fields' | 'title'>, query: SceneQuery): SceneQueryAnswer => {
  const ofKind = [...reader.nodes()].flatMap((handle) => {
    const record = handle.kind === query.kind ? reader.record(handle.id) : undefined
    return record ? [record] : []
  })
  const known = new Set(ofKind.flatMap((record) => Object.keys(record.attrs ?? {})))
  const unknown = ofKind.length ? [query.sort, ...Object.keys(query.where ?? {})].find((key) => key !== undefined && !known.has(key)) : undefined
  if (unknown !== undefined) { return { total: 0, rows: [], unknownField: { key: unknown, fields: [...known].sort() } } }
  const matching = ofKind.filter((record) => Object.entries(query.where ?? {}).every(([key, value]) => sameValue(record.attrs?.[key], value)))
  if (query.sort) {
    const key = query.sort, sign = query.order === 'asc' ? 1 : -1
    matching.sort((a, b) => {
      const va = a.attrs?.[key], vb = b.attrs?.[key]
      if (va === undefined || vb === undefined) { return compareValues(va, vb) }
      return sign * compareValues(va, vb)
    })
  }
  const limit = Math.max(1, Math.min(query.limit ?? 10, ROWS_MAX))
  return {
    total: matching.length,
    rows: matching.slice(0, limit).map((record) => ({
      ref: { node: record.id },
      title: semantics.title(record, record.id),
      kind: record.kind,
      values: semantics.fields('node', record.attrs, record.kind)
        .filter((field) => field.value !== undefined && field.role !== 'hidden')
        .map((field) => ({ key: field.key, label: field.label, value: field.display, ...(field.unit ? { unit: field.unit } : {}) })),
    })),
  }
}

export const refName = (ref: EntityRef): string => isNodeRef(ref) ? ref.node : `${ref.link.source} -> ${ref.link.target}`
