import { Activity, EncodingProfile, Link, ManifestContext, Node } from '../../contract'
import { formatValue, ValueFormat } from './format'

export type FieldRole = 'health' | 'primary' | 'secondary' | 'detail' | 'identifier' | 'hidden'

export type Outcome = 'ok' | 'warning' | 'error'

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
 *              drives in the encoding, how kinds and relations read, and whether an activity is an error. Answers
 *              from what the source declares, and falls back to inference from keys and the encoding profile.
 */

export default class Semantics {

  readonly context: ManifestContext | undefined

  readonly profile: EncodingProfile | undefined

  private _sets: Record<EntityType, Map<string, string[]>>

  constructor(context?: ManifestContext, profile: EncodingProfile | undefined = context?.encoding) {
    this.context = context
    this.profile = profile
    this._sets = { node: encodingKeys(profile, 'node'), link: encodingKeys(profile, 'link'), activity: encodingKeys(profile, 'activity') }
  }

  static readonly empty: Semantics = new Semantics()

  sets(entity: EntityType, key: string): string[] | undefined { return this._sets[entity].get(key) }

  // Declared keys first in their order, encoding-referenced keys before others; then attrs present but undeclared.
  fields(entity: EntityType, attrs: Record<string, unknown> | undefined): ResolvedField[] {
    const declared = this.context?.fields?.[entity] || []
    const present = Object.keys(attrs || {})
    const keys = [...declared, ...present.filter((key) => !declared.includes(key))]
    const ranked = keys
      .map((key, i) => ({ key, i, encoded: this._sets[entity].has(key) }))
      .sort((a, b) => Number(b.encoded) - Number(a.encoded) || a.i - b.i)
    return ranked.map(({ key, encoded }) => {
      const value = attrs?.[key]
      return {
        key,
        label: titleCase(key),
        value,
        display: formatValue(value),
        role: encoded ? 'primary' : 'detail',
        ...(this._sets[entity].get(key) ? { sets: this._sets[entity].get(key) } : {}),
        basis: 'inferred',
      }
    })
  }

  kindLabel(kind: string | undefined, plural: boolean = false): string {
    if (!kind) { return plural ? 'Nodes without a kind' : 'No kind' }
    const label = titleCase(kind)
    return plural ? (label.endsWith('s') ? label : label + 's') : label
  }

  // How a node reads a relation it is part of: outgoing "→ calls", incoming "← calls".
  relationPhrase(kind: string | undefined, direction: 'in' | 'out'): string {
    return `${direction === 'out' ? '→' : '←'} ${kind || 'linked'}`
  }

  outcomeOf(activity: Pick<Activity, 'kind'>): Outcome {
    return activity.kind.toLowerCase() === 'error' ? 'error' : 'ok'
  }

  title(entity: Pick<Node, 'id' | 'label'> | undefined, id: string): string { return entity?.label || id }

  linkTitle(link: Pick<Link, 'source' | 'target'>, nodeTitle: (id: string) => string): string {
    return `${nodeTitle(link.source)} → ${nodeTitle(link.target)}`
  }
}
