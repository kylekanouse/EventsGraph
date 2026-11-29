import { EncodingProfile, Node, NodeRule, ValueMapping } from '../../contract'
import type { Rgb } from '../engine/scene/SceneRenderer'
import { HEALTH_LOOK, HEALTH_ORDER, Health } from './Semantics'

export type Swatch = Rgb | string

export interface LegendRow {
  label: string
  swatch?: Swatch
  shape: 'dot' | 'line' | 'particle' | 'pulse' | 'size' | 'ring' | 'diamond'
  ring?: 'single' | 'double' | 'dashed'
  detail?: string
  // Set on kind rows, which show and hide their kind's layer.
  kind?: string
  count?: number
}

export interface LegendSection {
  title: string
  rows: LegendRow[]
}

type Match = Record<string, unknown> | undefined

const valueAt = (entity: Record<string, unknown>, path: string): unknown =>
  path.startsWith('attrs.') ? (entity.attrs as Record<string, unknown> | undefined)?.[path.slice(6)] : entity[path]

const matches = (match: Match, entity: Record<string, unknown>): boolean =>
  !match || Object.entries(match).every(([path, value]) => valueAt(entity, path) === value)

const fieldName = (path: string): string => path.startsWith('attrs.') ? path.slice(6) : path

const describeMatch = (match: Match): string | undefined => {
  const entries = Object.entries(match || {})
  return entries.length ? entries.map(([path, value]) => fieldName(path) === 'kind' ? String(value) : `${fieldName(path)} = ${String(value)}`).join(', ') : undefined
}

const describeMapping = (mapping: ValueMapping): string => {
  const domain = mapping.domain ? ` ${mapping.domain[0]} → ${mapping.domain[1]}` : ''
  return `by ${fieldName(mapping.from)}${domain}${mapping.scale && mapping.scale !== 'linear' ? ` (${mapping.scale})` : ''}`
}

export type ValueLabel = (key: string, value: string, kind?: string) => string | undefined

const colourRows = (rules: Array<{ match?: Match, color?: NodeRule['color'] }>, shape: LegendRow['shape'], all: string, valueLabel?: ValueLabel): LegendRow[] =>
  rules.flatMap((rule): LegendRow[] => {
    if (!rule.color) { return [] }
    const where = describeMatch(rule.match)
    if (typeof rule.color === 'string') { return [{ label: where ?? all, swatch: rule.color, shape }] }
    const name = fieldName(rule.color.from)
    return [
      ...Object.entries(rule.color.map).map(([value, color]): LegendRow => ({ label: (rule.color as { labels?: Record<string, string> }).labels?.[value] ?? valueLabel?.(name, value, typeof rule.match?.kind === 'string' ? rule.match.kind : undefined) ?? `${name}: ${value}`, swatch: color, shape, detail: where })),
      ...(rule.color.default ? [{ label: `${name}: other`, swatch: rule.color.default, shape, detail: where }] : []),
    ]
  })

/**
 * legendFromEncoding
 *
 * @description A legend read back from the encoding in use: every colour a rule sets, what sets size, how activities
 *              look, and the kinds present with their counts. Nodes no colour rule covers are sampled from the scene,
 *              so every colour on screen has a row.
 */

export const legendFromEncoding = (
  profile: EncodingProfile | undefined,
  nodes: Iterable<Readonly<Node>>,
  swatch: (node: Readonly<Node>) => Rgb | undefined = () => undefined,
  // Nodes by health, when the source declares a health field.
  health?: Partial<Record<Health, number>>,
  // Whether any activity kind can be an error, so the error glyph needs a row.
  errorsDeclared: boolean = false,
  // What a mapped value means when the colour map does not say: the ontology's value labels.
  valueLabel?: ValueLabel,
): LegendSection[] => {

  const nodeRules = profile?.nodes || []
  const colourRules = nodeRules.filter((rule) => rule.color)
  const kinds = new Map<string, { count: number, swatch?: Rgb }>()
  const fallback = new Map<string, { label: string, swatch?: Rgb, count: number }>()

  for (const node of nodes) {
    const kind = node.kind ?? ''
    const entry = kinds.get(kind)
    if (entry) { entry.count++ } else { kinds.set(kind, { count: 1, swatch: swatch(node) }) }
    if (colourRules.some((rule) => matches(rule.match, node as Record<string, unknown>))) { continue }
    const key = node.color ?? (node.group !== undefined ? `group ${String(node.group)}` : kind ? kind : 'no kind')
    const seen = fallback.get(key)
    if (seen) { seen.count++ } else { fallback.set(key, { label: node.color ? `colour ${node.color}` : key, swatch: swatch(node), count: 1 }) }
  }

  const sections: LegendSection[] = []

  sections.push({
    title: 'Kinds',
    rows: [...kinds].sort((a, b) => b[1].count - a[1].count || Number(a[0] === '') - Number(b[0] === '') || a[0].localeCompare(b[0]))
      .map(([kind, { count, swatch: s }]) => ({ label: kind || 'no kind', kind, count, swatch: s, shape: 'dot' })),
  })

  if (health) {
    sections.push({
      title: 'Health',
      rows: HEALTH_ORDER.map((state): LegendRow => {
        const look = HEALTH_LOOK[state]
        return { label: look.label, swatch: look.color, shape: look.ring ? 'ring' : 'dot', ring: look.ring, count: health[state] ?? 0, detail: look.ring ? `${look.ring} ring` : state === 'inactive' ? 'dimmed' : 'no ring' }
      }).filter((row) => row.count || row.shape === 'ring'),
    })
  }

  const nodeColours = [
    ...colourRows(nodeRules, 'dot', 'All nodes', valueLabel),
    ...[...fallback.values()].map((row): LegendRow => ({ label: row.label, swatch: row.swatch, shape: 'dot', detail: 'default colour', count: row.count })),
  ]
  if (nodeColours.length) { sections.push({ title: 'Node colour', rows: nodeColours }) }

  const sizes = nodeRules.filter((rule) => rule.size && typeof rule.size !== 'number')
    .map((rule): LegendRow => ({ label: describeMapping(rule.size as ValueMapping), shape: 'size', detail: describeMatch(rule.match) }))
  if (sizes.length) { sections.push({ title: 'Node size', rows: sizes }) }

  const links = colourRows(profile?.links || [], 'line', 'All links', valueLabel)
  if (links.length) { sections.push({ title: 'Link colour', rows: links }) }

  const activities = (profile?.activities || []).flatMap((rule): LegendRow[] => {
    const where = describeMatch(rule.match) ?? 'Any activity'
    return [
      ...(rule.particle ? [{ label: where, swatch: rule.particle.color, shape: 'particle' as const, detail: 'moves along a link' }] : []),
      ...(rule.pulse ? [{ label: where, swatch: rule.pulse.color, shape: 'pulse' as const, detail: 'pulses on a node' }] : []),
    ]
  })
  sections.push({
    title: 'Activity',
    rows: [
      ...(activities.length ? activities : [{ label: 'Any activity', shape: 'particle' as const, detail: 'a particle along a link or a pulse on a node, in the link or node colour' }]),
      ...(errorsDeclared ? [{ label: 'Error', shape: 'diamond' as const, detail: 'an activity whose outcome is an error is drawn as a diamond' }] : []),
    ],
  })

  return sections
}

export const cssColour = (swatch: Swatch | undefined): string | undefined => {
  if (swatch === undefined) { return undefined }
  if (typeof swatch === 'string') { return swatch }
  return `rgb(${swatch.map((c) => Math.round(Math.max(0, Math.min(1, c)) * 255)).join(', ')})`
}
