import { Link, Node, linkKey } from '../../contract'
import type { Rgb } from '../engine/scene/SceneRenderer'
import type { SceneReader } from './SceneReader'
import EventLog, { LogEntry } from './EventLog'
import Semantics, { ResolvedField } from './Semantics'
import { EntityRef, isNodeRef, refKey } from './refs'

export interface AvailableAction {
  id: string
  label: string
  effect: 'navigate' | 'read' | 'write'
  url?: string
  description?: string
  confirm?: string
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
  activity: { counts: Record<string, number>, errors60s: number, means: Record<string, number>, recent: LogEntry[] }
  record: Record<string, unknown>
  actions: AvailableAction[]
  removed?: true
}

export interface HoverSummary {
  ref: EntityRef
  header: EntityHeader
  values: ResolvedField[]
  errors60s: number
}

export interface DetailsInputs {
  reader: Pick<SceneReader, 'record' | 'linkRecord' | 'links' | 'nodes' | 'size'>
  log: Pick<EventLog, 'entity' | 'recent' | 'updatedAt'>
  semantics: Semantics
  source?: { oracle: string, context: string }
  swatch?: (node: Readonly<Node>) => Rgb | undefined
  withheld?: (entity: 'node' | 'link') => number | undefined
}

const SUMMARY_PRIMARY: number = 2

const HTTP = /^https?:\/\//i

const nodeTitle = (inputs: DetailsInputs, id: string): string => inputs.semantics.title(inputs.reader.record(id), id)

const split = (fields: ResolvedField[]): { summary: ResolvedField[], fields: ResolvedField[] } => {
  const visible = fields.filter((field) => field.role !== 'hidden')
  const health = visible.filter((field) => field.role === 'health')
  const primary = visible.filter((field) => field.role === 'primary').slice(0, SUMMARY_PRIMARY)
  const summary = [...health, ...primary]
  return { summary, fields: visible.filter((field) => !summary.includes(field)) }
}

const sumCounts = (counts: Record<string, number>): number => Object.values(counts).reduce((a, b) => a + b, 0)

const removed = (ref: EntityRef, previous: EntityDetails | undefined): EntityDetails => ({
  ref,
  header: previous?.header ?? { title: isNodeRef(ref) ? ref.node : `${ref.link.source} → ${ref.link.target}`, id: isNodeRef(ref) ? ref.node : linkKey(ref.link.source, ref.link.target) },
  summary: [], fields: [], connections: [], record: previous?.record ?? {}, actions: [],
  activity: { counts: {}, errors60s: 0, means: {}, recent: [] },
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
      phrase: semantics.relationPhrase(link.kind, direction),
      direction,
      requests60s: sumCounts(log.entity(refKey({ link: { source: link.source, target: link.target } })).counts),
    }
  }).sort((a, b) => b.requests60s - a.requests60s || a.title.localeCompare(b.title))

  const activity = log.entity(refKey(ref))

  return {
    ref,
    header: {
      title: semantics.title(node, id),
      kind: node.kind,
      kindLabel: node.kind ? semantics.kindLabel(node.kind) : undefined,
      id,
      swatch: inputs.swatch?.(node),
      updated: updatedAt !== undefined ? { at: updatedAt, basis: 'received' } : undefined,
      source: inputs.source,
    },
    ...split(semantics.fields('node', node.attrs)),
    withheld: inputs.withheld?.('node'),
    description: node.desc && node.desc !== node.label ? node.desc : undefined,
    connections,
    activity: { ...activity, recent: log.recent(refKey(ref), 10) },
    record: { ...node },
    actions: nodeActions(node),
  }
}

export const buildLinkDetails = (link: { source: string, target: string }, inputs: DetailsInputs, previous?: EntityDetails): EntityDetails => {

  const ref: EntityRef = { link }
  const record: Readonly<Link> | undefined = inputs.reader.linkRecord(link.source, link.target)
  if (!record) { return removed(ref, previous) }

  const { semantics, log } = inputs
  const activity = log.entity(refKey(ref))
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
    activity: { ...activity, recent: log.recent(refKey(ref), 10) },
    record: { ...record },
    actions: [],
  }
}

export const buildDetails = (ref: EntityRef, inputs: DetailsInputs, previous?: EntityDetails): EntityDetails =>
  isNodeRef(ref) ? buildNodeDetails(ref.node, inputs, previous) : buildLinkDetails(ref.link, inputs, previous)

export const buildHoverSummary = (ref: EntityRef, inputs: DetailsInputs): HoverSummary | undefined => {
  const details = buildDetails(ref, inputs)
  if (details.removed) { return undefined }
  return { ref, header: details.header, values: [...details.summary, ...details.fields].slice(0, 3), errors60s: details.activity.errors60s }
}

export interface Overview {
  kinds: Array<{ kind: string, label: string, count: number, swatch?: Rgb }>
  // Entities with the most errors in the last 60 seconds, worst first.
  worst: Array<{ ref: EntityRef, title: string, errors60s: number }>
  nodes: number
}

export const buildOverview = (inputs: DetailsInputs, limit: number = 5): Overview => {
  const kinds = new Map<string, { count: number, swatch?: Rgb }>()
  const worst: Overview['worst'] = []
  for (const handle of inputs.reader.nodes()) {
    const kind = handle.kind ?? ''
    const entry = kinds.get(kind)
    if (entry) { entry.count++ } else {
      const record = inputs.reader.record(handle.id)
      kinds.set(kind, { count: 1, swatch: record ? inputs.swatch?.(record) : undefined })
    }
    const errors60s = inputs.log.entity('node:' + handle.id).errors60s
    if (errors60s > 0) { worst.push({ ref: { node: handle.id }, title: handle.label || handle.id, errors60s }) }
  }
  return {
    kinds: [...kinds].map(([kind, { count, swatch }]) => ({ kind, label: inputs.semantics.kindLabel(kind || undefined, count !== 1), count, swatch }))
      .sort((a, b) => b.count - a.count || Number(a.kind === '') - Number(b.kind === '') || a.label.localeCompare(b.label)),
    worst: worst.sort((a, b) => b.errors60s - a.errors60s || a.title.localeCompare(b.title)).slice(0, limit),
    nodes: inputs.reader.size,
  }
}

// The selection order for previous and next: visible nodes by title.
export const nodeOrder = (inputs: Pick<DetailsInputs, 'reader' | 'semantics'>, visible: (kind: string | undefined) => boolean): EntityRef[] =>
  [...inputs.reader.nodes()].filter((node) => visible(node.kind))
    .map((node) => ({ id: node.id, title: node.label || node.id }))
    .sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }))
    .map(({ id }) => ({ node: id }))
