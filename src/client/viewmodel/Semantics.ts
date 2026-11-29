import {
  Activity, EncodingProfile, FieldDescriptor, HEALTH_SEVERITY, Health, Link, ManifestContext, Node, Ontology, Outcome, entityType, healthField,
  ROLES, healthOf, occurrenceType, propertiesOf, relationType,
} from '../../contract'
import { formatValue, ValueFormat } from './format'

export type FieldRole = typeof ROLES[number]

export type { Health, Outcome }

const ROLE_ORDER: Record<FieldRole, number> = Object.fromEntries(ROLES.map((role, i) => [role, i])) as Record<FieldRole, number>

export interface HealthLook {
  label: string
  // Undefined for health that draws no ring.
  color?: string
  ring?: 'single' | 'double' | 'dashed'
}

// One fixed palette for every source; the ring style is a second cue so colour is never the only one.
export const HEALTH_LOOK: Record<Health, HealthLook> = {
  critical: { label: 'Critical', color: '#f85149', ring: 'double' },
  warning: { label: 'Warning', color: '#d29922', ring: 'single' },
  unknown: { label: 'Unknown', color: '#8b949e', ring: 'dashed' },
  ok: { label: 'OK' },
  inactive: { label: 'Inactive' },
}

export const HEALTH_ORDER: Health[] = ['critical', 'warning', 'unknown', 'ok', 'inactive']

export { HEALTH_SEVERITY }

export type EntityType = 'node' | 'link' | 'activity'

export interface ResolvedField {
  key: string
  label: string
  value: unknown
  display: string
  unit?: string
  format?: ValueFormat
  role: FieldRole
  // Channels this field drives in the encoding, such as "colour" or "size".
  sets?: string[]
  // Declared by the source, or inferred by the viewer from keys and the encoding.
  basis: 'declared' | 'inferred'
}

const CHANNELS: Record<EntityType, Array<[string, string]>> = {
  node: [['color', 'colour'], ['size', 'size'], ['charge', 'spacing']],
  link: [['color', 'colour'], ['distance', 'length'], ['width', 'width']],
  activity: [['particle', 'particle'], ['pulse', 'pulse'], ['sound', 'sound']],
}

// Every `from` and `match` key a rule's channels read, mapped to the channel names they drive.
const encodingKeys = (profile: EncodingProfile | undefined, entity: EntityType): Map<string, string[]> => {
  const out = new Map<string, string[]>()
  const add = (path: string, channel: string): void => {
    if (!path.startsWith('attrs.')) { return }
    const key = path.slice(6), list = out.get(key) || []
    if (!list.includes(channel)) { list.push(channel) }
    out.set(key, list)
  }
  const rules = (entity === 'node' ? profile?.nodes : entity === 'link' ? profile?.links : profile?.activities) || []
  const walk = (value: unknown, channel: string): void => {
    if (!value || typeof value !== 'object') { return }
    const from = (value as { from?: unknown }).from
    if (typeof from === 'string') { add(from, channel) }
    Object.values(value as Record<string, unknown>).forEach((inner) => walk(inner, channel))
  }
  rules.forEach((rule) => {
    CHANNELS[entity].forEach(([field, channel]) => walk((rule as Record<string, unknown>)[field], channel))
    Object.keys(rule.match || {}).forEach((path) => add(path, 'filter'))
  })
  out.forEach((channels, key) => {
    const real = channels.filter((c) => c !== 'filter')
    if (real.length) { out.set(key, real) } else { out.delete(key) }
  })
  return out
}

const titleCase = (key: string): string => key
  .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
  .replace(/[_-]+/g, ' ')
  .replace(/^./, (c) => c.toUpperCase())

/**
 * Semantics
 *
 * @description Resolved meaning for one open context: which fields an entity has and in what order, what each
 *              drives in the encoding, how kinds and relations read, a node's health, and an activity's outcome.
 *              Answers from the deployment's ontology, whose types are the kinds, then from what the context
 *              declares, and falls back to inference from keys and the encoding.
 */

export default class Semantics {

  readonly context: ManifestContext | undefined

  readonly profile: EncodingProfile | undefined

  readonly ontology: Ontology | undefined

  private _sets: Record<EntityType, Map<string, string[]>>

  constructor(context?: ManifestContext, profile: EncodingProfile | undefined = context?.encoding, ontology?: Ontology) {
    this.context = context
    this.profile = profile
    this.ontology = ontology
    this._sets = { node: encodingKeys(profile, 'node'), link: encodingKeys(profile, 'link'), activity: encodingKeys(profile, 'activity') }
  }

  static readonly empty: Semantics = new Semantics()

  sets(entity: EntityType, key: string): string[] | undefined { return this._sets[entity].get(key) }

  // Declared fields by role (health, primary, secondary, detail, identifier) in declared order; undeclared keys that
  // the encoding reads count as primary. Attrs present but undeclared come last.
  fields(entity: EntityType, attrs: Record<string, unknown> | undefined, kind?: string): ResolvedField[] {
    const type = entity === 'node' ? entityType(this.ontology, kind) : entity === 'activity' ? occurrenceType(this.ontology, kind) : undefined
    const declared: FieldDescriptor[] = propertiesOf(type, this.context?.fields?.[entity])
    const declaredKeys = declared.map((field) => field.key)
    const present = Object.keys(attrs || {}).filter((key) => !declaredKeys.includes(key)).map((key): FieldDescriptor => ({ key }))
    const resolved = [...declared, ...present].map((field, i) => {
      const described = Object.keys(field).length > 1
      const role: FieldRole = field.role ?? (this._sets[entity].has(field.key) ? 'primary' : 'detail')
      const value = attrs?.[field.key]
      const sets = this._sets[entity].get(field.key)
      const out: ResolvedField = {
        key: field.key,
        label: field.label ?? titleCase(field.key),
        value,
        display: (field as { values?: Record<string, string> }).values?.[String(value)] ?? formatValue(value, { format: field.format }),
        role,
        basis: described ? 'declared' : 'inferred',
        ...(field.unit ? { unit: field.unit } : {}),
        ...(field.format ? { format: field.format } : {}),
        ...(sets ? { sets } : {}),
      }
      return { out, i, rank: ROLE_ORDER[role] }
    })
    return resolved.sort((a, b) => a.rank - b.rank || a.i - b.i).map(({ out }) => out)
  }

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
    return occurrenceType(this.ontology, kind)?.label ?? this.context?.kinds?.activity?.find((k) => k.kind === kind)?.label ?? kind
  }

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

  // The activity's own outcome, else its kind's declared outcome, else an error only for a kind named error.
  outcomeOf(activity: Pick<Activity, 'kind'> & { outcome?: Outcome }): Outcome {
    if (activity.outcome) { return activity.outcome }
    const declared = occurrenceType(this.ontology, activity.kind)?.outcome ?? this.context?.kinds?.activity?.find((k) => k.kind === activity.kind)?.outcome
    if (declared) { return declared }
    return activity.kind.toLowerCase() === 'error' ? 'error' : 'ok'
  }

  title(entity: Pick<Node, 'id' | 'label'> | undefined, id: string): string { return entity?.label || id }

  linkTitle(link: Pick<Link, 'source' | 'target'>, nodeTitle: (id: string) => string): string {
    return `${nodeTitle(link.source)} → ${nodeTitle(link.target)}`
  }
}
