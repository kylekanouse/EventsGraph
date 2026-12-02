import { Node } from '../../contract'
import type { Rgb } from '../engine/scene/SceneRenderer'
import { HEALTH_LOOK, HEALTH_ORDER, Health } from './Semantics'
import { ColourRole, identityRole, identitySlotOf } from './expression/roles'
import { bandRoles, grammarRow } from './expression/grammar'
import { Occurrence, cueForm, describeForm } from './expression/lexicon'
import type Semantics from './Semantics'
import { entityType } from '../../contract'

export type Swatch = Rgb | string | { role: ColourRole }

export const healthSwatch = (health: Health): Swatch | undefined => {
  const role = HEALTH_LOOK[health].role
  return role ? { role } : undefined
}

export interface LegendRow {
  label: string
  swatch?: Swatch
  shape: 'dot' | 'line' | 'particle' | 'pulse' | 'size' | 'ring' | 'diamond'
  ring?: 'single' | 'double' | 'dashed'
  detail?: string
  // Set on kind rows, which show and hide their kind's layer.
  kind?: string
  count?: number
  // Set on sound rows: the cue's meaning, so the row can play it.
  cue?: Occurrence
}

export interface LegendSection {
  title: string
  rows: LegendRow[]
}

const srgb = (c: number): number => c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055

/**
 * legendFromGrammar
 *
 * @description The legend for a context drawn from meaning: the same rows for every source, generated from the grammar
 *              and what is on screen. Kinds in their identity colours; health and outcomes as the grammar draws them;
 *              what each type's size measures. Nothing a source chose is read.
 */

export const legendFromGrammar = (
  semantics: Pick<Semantics, 'ontology' | 'kindLabel' | 'magnitudeFieldOf' | 'declaresHealth' | 'facetsOf' | 'provenanceOf' | 'sourceSlot' | 'sourceLabel'>,
  nodes: Iterable<Readonly<Node>>,
  health?: Partial<Record<Health, number>>,
  outcomes: { warning: boolean, error: boolean } = { warning: false, error: false },
): LegendSection[] => {
  const kinds = new Map<string, number>()
  // For types whose fill shows a property: each value present, by type.
  const fills = new Map<string, Map<string, number>>()
  // Sources marked in some node's band, with how many nodes carry their mark; disputed and provisional nodes.
  const marked = new Map<string, number>()
  let disputed = 0, provisional = 0
  for (const node of nodes) {
    kinds.set(node.kind ?? '', (kinds.get(node.kind ?? '') ?? 0) + 1)
    const facets = semantics.facetsOf(node), provenance = semantics.provenanceOf(node)
    const band = bandRoles(facets, provenance, (source) => semantics.sourceSlot(source))
    provenance.sources.forEach((source, i) => { if (band[i]) { marked.set(source, (marked.get(source) ?? 0) + 1) } })
    if (facets.some((entry) => entry.facet === 'Disputed')) { disputed++ }
    if (facets.some((entry) => entry.facet === 'Provisional')) { provisional++ }
    const fill = entityType(semantics.ontology, node.kind)?.fill
    const value = fill !== undefined ? node.attrs?.[fill] : undefined
    if (value === undefined || value === null) { continue }
    const values = fills.get(node.kind ?? '') ?? new Map<string, number>()
    values.set(String(value), (values.get(String(value)) ?? 0) + 1)
    fills.set(node.kind ?? '', values)
  }
  const ordered = [...kinds].sort((a, b) => b[1] - a[1] || Number(a[0] === '') - Number(b[0] === '') || a[0].localeCompare(b[0]))
  const sections: LegendSection[] = [{
    title: 'Kinds',
    rows: ordered.map(([kind, count]) => ({
      label: semantics.kindLabel(kind || undefined, count !== 1), kind, count, shape: 'dot',
      swatch: { role: identityRole(identitySlotOf(kind, entityType(semantics.ontology, kind || undefined)?.identity)) },
    })),
  }]
  fills.forEach((values, kind) => {
    const type = entityType(semantics.ontology, kind || undefined)
    const property = type?.properties?.find((p) => p.key === type.fill)
    sections.push({
      title: property?.label ?? type?.fill ?? '',
      rows: [...values].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([value, count]) => ({
        label: property?.values?.[value] ?? value, count, shape: 'dot', detail: semantics.kindLabel(kind || undefined, true),
        swatch: { role: identityRole(identitySlotOf(`${type?.fill}=${value}`, property?.slots?.[value])) },
      })),
    })
  })
  if (marked.size || disputed) {
    sections.push({
      title: 'Reported by',
      rows: [
        ...[...marked].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([source, count]): LegendRow => ({
          label: semantics.sourceLabel(source), count, shape: 'dot', detail: 'its mark in the band, where fewer sources report a node than report its kind',
          swatch: { role: identityRole(semantics.sourceSlot(source)) },
        })),
        ...(disputed ? [{ label: 'Disputed', count: disputed, shape: 'dot' as const, swatch: { role: 'semantic.warning' as const }, detail: 'the last mark: its sources disagree' }] : []),
      ],
    })
  }
  if (provisional) {
    sections.push({ title: 'Known only by reference', rows: [{ label: 'Named by a relation, reported by no source', count: provisional, shape: 'ring', detail: grammarRow('provisional')?.cues.map((cue) => cue.detail).join(', ') }] })
  }
  if (health && semantics.declaresHealth) {
    sections.push({
      title: 'Health',
      rows: HEALTH_ORDER.map((state): LegendRow => {
        const look = HEALTH_LOOK[state], row = grammarRow(`health.${state}`)
        return { label: look.label, swatch: healthSwatch(state), shape: look.ring ? 'ring' : 'dot', ring: look.ring, count: health[state] ?? 0, detail: row?.cues.map((cue) => cue.detail).filter(Boolean).join(', ') || 'no ring' }
      }).filter((row) => row.count || row.shape === 'ring'),
    })
  }
  const sizes = ordered.flatMap(([kind]): LegendRow[] => {
    const field = semantics.magnitudeFieldOf(kind || undefined)
    return field ? [{ label: `by ${field.label ?? field.key}${field.unit ? `, ${field.unit}` : ''}`, shape: 'size', detail: semantics.kindLabel(kind || undefined, true) }] : []
  })
  if (sizes.length) { sections.push({ title: 'Size', rows: sizes }) }
  sections.push({
    title: 'Activity',
    rows: [
      { label: 'Any activity', shape: 'particle', detail: 'a particle along a link or a pulse on a node, in its node\'s colour' },
      ...(outcomes.warning ? [{ label: 'Warning', shape: 'pulse' as const, swatch: { role: 'semantic.warning' as const }, detail: 'an activity whose outcome is a warning' }] : []),
      ...(outcomes.error ? [{ label: 'Error', shape: 'diamond' as const, swatch: { role: 'semantic.error' as const }, detail: 'an activity whose outcome is an error is drawn as a diamond' }] : []),
    ],
  })
  return sections
}

/**
 * soundSection
 *
 * @description Every cue the context's occurrence kinds can sound, one row per distinct cue form with the kinds that
 *              sound it, and how routine activity is heard. Each cue row carries its meaning so the legend can play it
 *              (Principle 13). Undefined when the context declares no kinds.
 */

export const soundSection = (semantics: Pick<Semantics, 'activityLabel' | 'outcomeOf' | 'saliencesOf' | 'occurrenceOf'>, kinds: ReadonlyArray<string>): LegendSection | undefined => {
  if (!kinds.length) { return undefined }
  const forms = new Map<string, { cue: Occurrence, detail: string, kinds: string[] }>()
  let routine = false
  kinds.forEach((kind) => {
    const { outcome, direction } = semantics.occurrenceOf({ kind })
    semantics.saliencesOf(kind).forEach((salience) => {
      const cue: Occurrence = { outcome, salience, ...(direction ? { direction } : {}) }
      const form = cueForm(cue)
      if (!form) { routine = true; return }
      const detail = describeForm(form)
      const entry = forms.get(detail) ?? { cue, detail, kinds: [] }
      entry.kinds.push(semantics.activityLabel(kind))
      forms.set(detail, entry)
    })
  })
  const order = (cue: Occurrence): number => (cue.salience === 'major' ? 0 : 10) + ['error', 'warning', 'ok'].indexOf(cue.outcome)
  return {
    title: 'Sound',
    rows: [
      ...[...forms.values()].sort((a, b) => order(a.cue) - order(b.cue)).map((entry): LegendRow => ({ label: entry.kinds.join(', '), shape: 'pulse', detail: `${entry.detail}; in the voice of its node's kind`, cue: entry.cue })),
      ...(routine ? [{ label: 'Routine activity', shape: 'particle' as const, detail: 'quiet grains, and a soft bed when busy' }] : []),
    ],
  }
}

// A role swatch needs the renderer's theme to become a colour.
export const cssColour = (swatch: Swatch | undefined, roleColour?: (role: ColourRole) => string): string | undefined => {
  if (swatch === undefined) { return undefined }
  if (typeof swatch === 'string') { return swatch }
  if (!Array.isArray(swatch)) { return roleColour?.(swatch.role) }
  // A scene colour is linear light; the page draws sRGB.
  return `rgb(${swatch.map((c) => Math.round(srgb(Math.max(0, Math.min(1, c))) * 255)).join(', ')})`
}
