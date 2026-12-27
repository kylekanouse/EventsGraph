import {
  Activity, Coordinate, Direction, Facet, FieldDescriptor, HEALTH_ONSET, HEALTH_RECOVERY, HEALTH_SEVERITY, Health, Link, ManifestContext, MeaningRole, Node,
  Ontology, Outcome, Provenance, ROLES, Salience, coordinatesOf, disclosureOf, entityType, facetsOf, healthField, healthOf, magnitudeField, magnitudeOf,
  meaningOf, occurrenceMagnitude, occurrenceType, outcomeOf, propertiesOf, provenanceOf, relationType, salienceOf, sourceDeclaration,
} from '../../contract'
import { identitySlotOf } from './expression/roles'
import { formatValue, ValueFormat } from './format'
import type { ColourRole } from './expression/roles'

export type FieldRole = typeof ROLES[number]

export type { Health, Outcome }

// Panel order: health first, then by prominence; a field's meaning places it where no prominence is given.
const ROLE_ORDER: Record<FieldRole, number> = { health: 0, primary: 1, secondary: 2, magnitude: 2, group: 3, detail: 4, position: 5, identifier: 6, hidden: 7 }

// The panel bucket: its prominence, else its meaning, else what the viewer infers.
const displayRole = (field: FieldDescriptor): FieldRole | undefined => {
  const meaning = meaningOf(field)
  return disclosureOf(field) ?? (meaning === 'magnitude' ? 'secondary' : meaning)
}

export interface HealthLook {
  label: string
  // Undefined for health that draws no ring.
  role?: ColourRole
  ring?: 'single' | 'double' | 'dashed'
}

// One look for every source; the ring style is a second cue so colour is never the only one.
export const HEALTH_LOOK: Record<Health, HealthLook> = {
  critical: { label: 'Critical', role: 'semantic.error', ring: 'double' },
  warning: { label: 'Warning', role: 'semantic.warning', ring: 'single' },
  unknown: { label: 'Unknown', role: 'semantic.unknown', ring: 'dashed' },
  ok: { label: 'OK' },
  inactive: { label: 'Inactive' },
}

export const HEALTH_ORDER: Health[] = ['critical', 'warning', 'unknown', 'ok', 'inactive']

export { HEALTH_SEVERITY }

export type EntityType = 'node' | 'link' | 'activity'

// An occurrence as the language reads it, whatever its kind is called.
export interface OccurrenceReading {
  outcome: Outcome
  salience: Salience
  direction?: Direction
  pairs?: string
  magnitude?: number
}

export interface ResolvedField {
  key: string
  label: string
  value: unknown
  display: string
  unit?: string
  format?: ValueFormat
  // Where the panel shows it: a prominence, or a meaning that places it.
  role: FieldRole
  meaning?: MeaningRole
  coordinate?: Coordinate
  // Channels this field drives because of what it means: "ring", "size" or "colour".
  sets?: string[]
  // Declared by the source, or inferred by the viewer from keys and the encoding.
  basis: 'declared' | 'inferred'
}

// The channels a field drives because of what it means: health rings, a magnitude sizes, a fill colours.
const channelsOf = (field: FieldDescriptor, fill: string | undefined): string[] | undefined => {
  const meaning = meaningOf(field)
  const out = [...(meaning === 'health' ? ['ring'] : []), ...(meaning === 'magnitude' ? ['size'] : []), ...(fill === field.key ? ['colour'] : [])]
  return out.length ? out : undefined
}

const titleCase = (key: string): string => key
  .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replace(/[_-]+/g, ' ')
  .replace(/^./, (c) => c.toUpperCase())

/**
 * Semantics
 *
 * @description Resolved meaning for one open context: which fields an entity has and in what order, what each
 *              drives because of what it means, how kinds and relations read, a node's health, and an activity's
 *              outcome. Answers from the deployment's ontology, whose types are the kinds, then from what the context
 *              declares, and falls back to inference from keys.
 */

export default class Semantics {

  readonly context: ManifestContext | undefined

  readonly ontology: Ontology | undefined

  // The open feed's source, which reports whatever names no source of its own.
  readonly feedSource: string | undefined

  constructor(context?: ManifestContext, ontology?: Ontology, feedSource?: string) {
    this.context = context
    this.ontology = ontology
    this.feedSource = feedSource
  }

  static readonly empty: Semantics = new Semantics()

  // Declared fields by role (health, primary, secondary, detail, identifier) in declared order. Attrs present but
  // undeclared come last.
  fields(entity: EntityType, attrs: Record<string, unknown> | undefined, kind?: string): ResolvedField[] {
    const type = entity === 'node' ? entityType(this.ontology, kind) : entity === 'activity' ? occurrenceType(this.ontology, kind) : undefined
    const declared: FieldDescriptor[] = propertiesOf(type, this.context?.fields?.[entity])
    const declaredKeys = declared.map((field) => field.key)
    const present = Object.keys(attrs || {}).filter((key) => !declaredKeys.includes(key)).map((key): FieldDescriptor => ({ key }))
    const resolved = [...declared, ...present].map((field, i) => {
      const described = Object.keys(field).length > 1
      const role: FieldRole = displayRole(field) ?? 'detail', meaning = meaningOf(field)
      const value = attrs?.[field.key]
      const sets = entity === 'node' ? channelsOf(field, entityType(this.ontology, kind)?.fill) : undefined
      const out: ResolvedField = {
        key: field.key,
        label: field.label ?? titleCase(field.key),
        value,
        display: (field as { values?: Record<string, string> }).values?.[String(value)] ?? formatValue(value, { format: field.format }),
        role,
        basis: described ? 'declared' : 'inferred',
        ...(meaning ? { meaning } : {}),
        ...(field.coordinate ? { coordinate: field.coordinate } : {}),
        ...(field.unit ? { unit: field.unit } : {}),
        ...(field.format ? { format: field.format } : {}),
        ...(sets ? { sets } : {}),
      }
      return { out, i, rank: ROLE_ORDER[role] }
    })
    return resolved.sort((a, b) => a.rank - b.rank || a.i - b.i).map(({ out }) => out)
  }

  // A node type's fields: its own in the ontology, then the context's. Where the operator pairs a role with one field,
  // the type's other fields with that role carry none.
  private _nodeFields(kind: string | undefined): FieldDescriptor[] {
    const type = entityType(this.ontology, kind), pair: Partial<Record<string, string>> = type?.facets?.pair ?? {}
    return propertiesOf(type, this.context?.fields?.node).map((field) => {
      const role = meaningOf(field), chosen = role ? pair[role] : undefined
      return chosen !== undefined && chosen !== field.key ? { ...field, role: undefined } : field
    })
  }

  // Where a node is by coordinate, read by role from whichever fields its type declares.
  coordinatesOf(node: Pick<Node, 'attrs' | 'kind'>): Partial<Record<Coordinate, number>> { return coordinatesOf(node.attrs, this._nodeFields(node.kind)) }

  // The field a node type measures itself by, when it declares one.
  magnitudeFieldOf(kind: string | undefined): FieldDescriptor | undefined { return magnitudeField(this._nodeFields(kind)) }

  // The node's one measure, 0..1, when its type declares one.
  magnitudeOf(node: Pick<Node, 'attrs' | 'kind'>): number | undefined { return magnitudeOf(node.attrs, magnitudeField(this._nodeFields(node.kind))) }

  // What a property's value means, from its type's value labels, or any type's when the type is not known.
  valueLabel(key: string, value: unknown, kind?: string): string | undefined {
    const own = entityType(this.ontology, kind)?.properties?.find((property) => property.key === key)?.values
    const labels = own ?? (this.ontology?.entities ?? []).flatMap((type) => type.properties ?? []).find((property) => property.key === key && property.values)?.values
    return labels?.[String(value)]
  }

  // Undefined when the source declares no health field: then nothing on screen claims a health.
  healthOf(node: Pick<Node, 'attrs' | 'kind'>): Health | undefined {
    return healthOf(node, healthField(propertiesOf(entityType(this.ontology, node.kind), this.context?.fields?.node)))
  }

  get declaresHealth(): boolean {
    return !!healthField(this.context?.fields?.node) || (this.ontology?.entities ?? []).some((type) => !!healthField(type.properties))
  }

  activityLabel(kind: string): string {
    if (kind === HEALTH_ONSET) { return 'Health worsened' }
    if (kind === HEALTH_RECOVERY) { return 'Health recovered' }
    return occurrenceType(this.ontology, kind)?.label ?? this.context?.kinds?.activity?.find((k) => k.kind === kind)?.label ?? kind
  }

  // Every action's title, wherever it is shown: only the open context can say what one of its actions is called.
  actionLabel(id: string): string { return this.context?.intents?.find((intent) => intent.intent === id)?.label ?? id }

  kindLabel(kind: string | undefined, plural: boolean = false): string {
    if (!kind) { return plural ? 'Nodes without a kind' : 'No kind' }
    const type = entityType(this.ontology, kind)
    const declared = type?.label ? type : this.context?.kinds?.node?.find((k) => k.kind === kind)
    const label = declared?.label ?? titleCase(kind)
    if (!plural) { return label }
    return declared?.plural ?? (label.endsWith('s') ? label : label + 's')
  }

  // How a node reads a relation it is part of: the declared label outgoing ("calls") and inverse label incoming
  // ("called by"); without them, "→ calls" and "← calls".
  relationPhrase(kind: string | undefined, direction: 'in' | 'out'): string {
    const declared = relationType(this.ontology, kind) ?? (kind ? this.context?.kinds?.link?.find((k) => k.kind === kind) : undefined)
    if (direction === 'out' && declared?.label) { return declared.label }
    if (direction === 'in' && declared?.inverseLabel) { return declared.inverseLabel }
    return `${direction === 'out' ? '→' : '←'} ${declared?.label ?? kind ?? 'linked'}`
  }

  // The activity's own outcome, else its kind's declared one, else ok: never read from what the kind is called.
  outcomeOf(activity: Pick<Activity, 'kind'> & { outcome?: Outcome }): Outcome {
    return outcomeOf(activity, occurrenceType(this.ontology, activity.kind)?.outcome ?? this.context?.kinds?.activity?.find((k) => k.kind === activity.kind)?.outcome)
  }

  /**
   * occurrenceOf
   *
   * @description What an occurrence means: outcome, salience, direction, its pair and magnitude, from its type in the
   *              ontology, else the context's kind, else the defaults. `entity` is the node it happens on, for
   *              salience and magnitude read from the entity. A change of health is the viewer's own occurrence: as
   *              salient as its entity type says, notable otherwise.
   */

  occurrenceOf(activity: Pick<Activity, 'kind'> & { outcome?: Outcome, magnitude?: number, attrs?: Record<string, unknown> }, entity?: { kind?: string, attrs?: Record<string, unknown> }): OccurrenceReading {
    const outcome = this.outcomeOf(activity)
    if (activity.kind === HEALTH_ONSET || activity.kind === HEALTH_RECOVERY) {
      const onset = activity.kind === HEALTH_ONSET
      return { outcome, salience: entityType(this.ontology, entity?.kind)?.transitions ?? 'notable', direction: onset ? 'onset' : 'recovery', pairs: onset ? HEALTH_RECOVERY : HEALTH_ONSET }
    }
    const type = occurrenceType(this.ontology, activity.kind), kind = this.context?.kinds?.activity?.find((k) => k.kind === activity.kind)
    const direction = type?.direction ?? kind?.direction, pairs = type?.pairs ?? kind?.pairs
    const magnitude = occurrenceMagnitude(activity, type?.magnitude ?? kind?.magnitude, entity?.attrs)
    return {
      outcome,
      salience: salienceOf(outcome, type?.salience ?? kind?.salience, activity.attrs, entity?.attrs),
      ...(direction ? { direction } : {}),
      ...(pairs ? { pairs } : {}),
      ...(magnitude !== undefined ? { magnitude } : {}),
    }
  }

  // Every salience an occurrence kind can have: its declared one, each step of a threshold rule, or the default.
  saliencesOf(kind: string): Salience[] {
    const declared = occurrenceType(this.ontology, kind)?.salience ?? this.context?.kinds?.activity?.find((k) => k.kind === kind)?.salience
    const fallback: Salience = this.outcomeOf({ kind }) === 'ok' ? 'routine' : 'notable'
    if (declared === undefined) { return [fallback] }
    if (typeof declared === 'string') { return [declared] }
    return [...new Set<Salience>(['routine', ...declared.steps.map(([, salience]) => salience)])]
  }

  // Who reports a node, in the one shape every source and this browser share.
  provenanceOf(node: Pick<Node, 'provenance'>): Provenance { return provenanceOf(node, this.feedSource) }

  // A source's identity slot, as curation declares it or by its name; and how it reads.
  sourceSlot(source: string): number { return identitySlotOf(source, sourceDeclaration(this.ontology, source)?.identity) }

  sourceLabel(source: string): string { return sourceDeclaration(this.ontology, source)?.label ?? source }

  // A node type's slot in the voice set: declared, else its identity slot, so its sound and its colour agree.
  voiceOf(kind: string | undefined): number {
    const type = entityType(this.ontology, kind)
    return type?.voice ?? identitySlotOf(kind ?? '', type?.identity)
  }

  // The facets a node has earned from its ingredients, in catalogue order.
  facetsOf(node: Pick<Node, 'attrs' | 'kind' | 'provenance'>): Facet[] {
    const withheld = new Set(entityType(this.ontology, node.kind)?.facets?.withhold ?? [])
    return facetsOf({ type: node.kind, attrs: node.attrs, fields: this._nodeFields(node.kind), provenance: this.provenanceOf(node) }).filter((entry) => !withheld.has(entry.facet))
  }

  title(entity: Pick<Node, 'id' | 'label'> | undefined, id: string): string { return entity?.label || id }

  linkTitle(link: Pick<Link, 'source' | 'target'>, nodeTitle: (id: string) => string): string {
    return `${nodeTitle(link.source)} → ${nodeTitle(link.target)}`
  }
}
