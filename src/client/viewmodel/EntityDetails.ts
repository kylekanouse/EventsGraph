import { Link, Node, ParamsSchema, linkKey } from '../../contract'
import type { Rgb } from '../engine/scene/SceneRenderer'
import type { SceneReader } from './SceneReader'
import EventLog, { LogEntry } from './EventLog'
import Semantics, { HEALTH_SEVERITY, Health, ResolvedField } from './Semantics'
import { EntityRef, isNodeRef, refKey } from './refs'

export interface AvailableAction {
  id: string
  label: string
  effect: 'navigate' | 'read' | 'write'
  url?: string
  description?: string
  confirm?: string
  // Parameters the read takes, filled in on a form before it is sent.
  params?: ParamsSchema
}

export interface Connection {
  ref: EntityRef
  title: string
  phrase: string
  direction: 'in' | 'out'
  requests60s: number
}

export interface EntityHeader {
  title: string
  kind?: string
  kindLabel?: string
  id: string
  swatch?: Rgb
  health?: Health
  updated?: { at: number, basis: 'source' | 'received' }
  source?: { oracle: string, context: string }
}

export interface EntityDetails {
  ref: EntityRef
  header: EntityHeader
  summary: ResolvedField[]
  fields: ResolvedField[]
  withheld?: number
  description?: string
  connections: Connection[]
  // errorKinds: the kinds among counts whose outcome is an error.
  activity: { counts: Record<string, number>, labels?: Record<string, string>, errorKinds: string[], errors60s: number, means: Record<string, number>, fields: ResolvedField[], recent: LogEntry[] }
  record: Record<string, unknown>
  actions: AvailableAction[]
  removed?: true
}

export interface HoverSummary {
  ref: EntityRef
  header: EntityHeader
  values: ResolvedField[]
  errors60s: number
  // What can be asked of the entity: the reads it offers besides its details.
  asks: string[]
}

export interface DetailsInputs {
  reader: Pick<SceneReader, 'record' | 'linkRecord' | 'links' | 'nodes' | 'size'>
  log: Pick<EventLog, 'entity' | 'recent' | 'updatedAt' | 'errors60s'>
  semantics: Semantics
  source?: { oracle: string, context: string }
  swatch?: (node: Readonly<Node>) => Rgb | undefined
  withheld?: (entity: 'node' | 'link') => number | undefined
  // The source's declared actions that apply to an entity.
  actions?: (ref: EntityRef, record: Readonly<Node> | Readonly<Link>) => AvailableAction[]
}

const SUMMARY_PRIMARY: number = 2

const HTTP = /^https?:\/\//i

const nodeTitle = (inputs: DetailsInputs, id: string): string => inputs.semantics.title(inputs.reader.record(id), id)

const split = (fields: ResolvedField[]): { summary: ResolvedField[], fields: ResolvedField[] } => {
  const visible = fields.filter((field) => field.role !== 'hidden')
  const health = visible.filter((field) => field.meaning === 'health')
  const primary = visible.filter((field) => field.role === 'primary' && field.meaning !== 'health').slice(0, SUMMARY_PRIMARY)
  const summary = [...health, ...primary]
  return { summary, fields: visible.filter((field) => !summary.includes(field)) }
}

// Means of numeric activity fields, labelled as the source declares them.
const activityOf = (inputs: DetailsInputs, key: string): EntityDetails['activity'] => {
  const { fieldMeans, ...activity } = inputs.log.entity(key)
  const fields = Object.keys(fieldMeans).length ? inputs.semantics.fields('activity', fieldMeans).filter((field) => field.value !== undefined && field.role !== 'hidden') : []
  const errorKinds = Object.keys(activity.counts).filter((kind) => inputs.semantics.outcomeOf({ kind }) === 'error')
  const labels = Object.fromEntries(Object.keys(activity.counts).map((kind) => [kind, inputs.semantics.activityLabel(kind)]))
  return { ...activity, labels, errorKinds, fields, recent: inputs.log.recent(key, 10) }
}

const sumCounts = (counts: Record<string, number>): number => Object.values(counts).reduce((a, b) => a + b, 0)

const removed = (ref: EntityRef, previous: EntityDetails | undefined): EntityDetails => ({
  ref,
  header: previous?.header ?? { title: isNodeRef(ref) ? ref.node : `${ref.link.source} → ${ref.link.target}`, id: isNodeRef(ref) ? ref.node : linkKey(ref.link.source, ref.link.target) },
  summary: [], fields: [], connections: [], record: previous?.record ?? {}, actions: [],
  activity: { counts: {}, errorKinds: [], errors60s: 0, means: {}, fields: [], recent: [] },
  removed: true,
})

const nodeActions = (node: Readonly<Node>): AvailableAction[] =>
  (node.url && HTTP.test(node.url)) ? [{ id: 'open-url', label: 'Open link', effect: 'navigate', url: node.url }] : []

export const buildNodeDetails = (id: string, inputs: DetailsInputs, previous?: EntityDetails): EntityDetails => {

  const ref: EntityRef = { node: id }
  const node = inputs.reader.record(id)
  if (!node) { return removed(ref, previous) }

  const { semantics, log } = inputs
  const updatedAt = log.updatedAt(id)
  const connections: Connection[] = [...inputs.reader.links(id)].map(({ link, direction }) => {
    const other = direction === 'out' ? link.target : link.source
    return {
      ref: { node: other },
      title: nodeTitle(inputs, other),
      phrase: (link.kinds ?? [link.kind]).map((kind) => semantics.relationPhrase(kind, direction)).join(', '),
      direction,
      requests60s: sumCounts(log.entity(refKey({ link: { source: link.source, target: link.target } })).counts),
    }
  }).sort((a, b) => b.requests60s - a.requests60s || a.title.localeCompare(b.title))

  return {
    ref,
    header: {
      title: semantics.title(node, id),
      kind: node.kind,
      kindLabel: node.kind ? semantics.kindLabel(node.kind) : undefined,
      id,
      swatch: inputs.swatch?.(node),
      health: semantics.healthOf(node),
      updated: updatedAt,
      source: inputs.source,
    },
    ...split(semantics.fields('node', node.attrs, node.kind)),
    withheld: inputs.withheld?.('node'),
    description: node.desc && node.desc !== node.label ? node.desc : undefined,
    connections,
    activity: activityOf(inputs, refKey(ref)),
    record: { ...node },
    actions: [...nodeActions(node), ...(inputs.actions?.(ref, node) ?? [])],
  }
}

export const buildLinkDetails = (link: { source: string, target: string }, inputs: DetailsInputs, previous?: EntityDetails): EntityDetails => {

  const ref: EntityRef = { link }
  const record: Readonly<Link> | undefined = inputs.reader.linkRecord(link.source, link.target)
  if (!record) { return removed(ref, previous) }

  const { semantics } = inputs
  const title = semantics.linkTitle(record, (id) => nodeTitle(inputs, id))

  return {
    ref,
    header: {
      title: record.label ? `${record.label} (${title})` : title,
      kind: record.kind,
      kindLabel: record.kind ? semantics.kindLabel(record.kind) : undefined,
      id: linkKey(record.source, record.target),
      source: inputs.source,
    },
    ...split(semantics.fields('link', record.attrs)),
    withheld: inputs.withheld?.('link'),
    connections: [
      { ref: { node: record.source }, title: nodeTitle(inputs, record.source), phrase: 'from', direction: 'in', requests60s: 0 },
      { ref: { node: record.target }, title: nodeTitle(inputs, record.target), phrase: 'to', direction: 'out', requests60s: 0 },
    ],
    activity: activityOf(inputs, refKey(ref)),
    record: { ...record },
    actions: inputs.actions?.(ref, record) ?? [],
  }
}

export const buildDetails = (ref: EntityRef, inputs: DetailsInputs, previous?: EntityDetails): EntityDetails =>
  isNodeRef(ref) ? buildNodeDetails(ref.node, inputs, previous) : buildLinkDetails(ref.link, inputs, previous)

export const buildHoverSummary = (ref: EntityRef, inputs: DetailsInputs): HoverSummary | undefined => {
  const details = buildDetails(ref, inputs)
  if (details.removed) { return undefined }
  const asks = details.actions.filter((action) => action.effect === 'read' && action.id !== 'describe').map((action) => action.label)
  return { ref, header: details.header, values: [...details.summary, ...details.fields].slice(0, 3), errors60s: details.activity.errors60s, asks }
}

export interface Overview {
  kinds: Array<{ kind: string, label: string, count: number, swatch?: Rgb }>
  // Nodes by health; empty when the source declares no health field.
  health: Partial<Record<Health, number>>
  // Unhealthy nodes and nodes with errors in the last 60 seconds: worst health first, then most errors.
  worst: Array<{ ref: EntityRef, title: string, errors60s: number, health?: Health }>
  nodes: number
}

export const buildOverview = (inputs: DetailsInputs, limit: number = 5): Overview => {
  const kinds = new Map<string, { count: number, swatch?: Rgb }>()
  const worst: Overview['worst'] = []
  const health: Overview['health'] = {}
  for (const handle of inputs.reader.nodes()) {
    const kind = handle.kind ?? ''
    const record = inputs.reader.record(handle.id)
    const entry = kinds.get(kind)
    if (entry) { entry.count++ } else { kinds.set(kind, { count: 1, swatch: record ? inputs.swatch?.(record) : undefined }) }
    const state = record ? inputs.semantics.healthOf(record) : undefined
    if (state) { health[state] = (health[state] ?? 0) + 1 }
    const errors60s = inputs.log.errors60s('node:' + handle.id)
    const unhealthy = state !== undefined && HEALTH_SEVERITY[state] > HEALTH_SEVERITY.ok
    if (errors60s > 0 || unhealthy) { worst.push({ ref: { node: handle.id }, title: handle.label || handle.id, errors60s, ...(state ? { health: state } : {}) }) }
  }
  const severity = (h: Health | undefined): number => h ? HEALTH_SEVERITY[h] : 0
  return {
    kinds: [...kinds].map(([kind, { count, swatch }]) => ({ kind, label: inputs.semantics.kindLabel(kind || undefined, count !== 1), count, swatch }))
      .sort((a, b) => b.count - a.count || Number(a.kind === '') - Number(b.kind === '') || a.label.localeCompare(b.label)),
    health,
    worst: worst.sort((a, b) => severity(b.health) - severity(a.health) || b.errors60s - a.errors60s || a.title.localeCompare(b.title)).slice(0, limit),
    nodes: inputs.reader.size,
  }
}

// The selection order for previous and next: visible nodes by title.
export const nodeOrder = (inputs: Pick<DetailsInputs, 'reader' | 'semantics'>, visible: (node: { id: string, kind?: string }) => boolean): EntityRef[] =>
  [...inputs.reader.nodes()].filter((node) => visible(node))
    .map((node) => ({ id: node.id, title: node.label || node.id }))
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
    .map(({ id }) => ({ node: id }))
