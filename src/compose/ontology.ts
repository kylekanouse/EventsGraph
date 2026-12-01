import {
  EMPTY_ONTOLOGY, EncodingProfile, EntityType, Intent, Manifest, ManifestContext, OccurrenceType, Ontology, Property, RelationType,
  describeField,
} from '../contract'
import type { MergeRules } from './World'

type Typed = { type: string, properties?: Property[] }

const kindsMatched = (rules: ReadonlyArray<{ match?: Record<string, unknown> }> | undefined): string[] =>
  (rules ?? []).flatMap((rule) => typeof rule.match?.kind === 'string' ? [rule.match.kind] : [])

const ordered = (declared: string[], matched: string[]): string[] => [...new Set([...declared, ...matched])]

// The channels of the rules that match on the kind alone, later rules winning, as one rule without a match.
const typeRule = <R extends { match?: Record<string, unknown> }>(rules: ReadonlyArray<R> | undefined, type: string): Omit<R, 'match'> | undefined => {
  const own = (rules ?? []).filter((rule) => rule.match && Object.keys(rule.match).length === 1 && rule.match.kind === type)
  if (!own.length) { return undefined }
  return own.reduce<Omit<R, 'match'>>((all, { match: _match, ...channels }) => ({ ...all, ...channels }), {} as Omit<R, 'match'>)
}

/**
 * implicitOntology
 *
 * @description The ontology a context declares without saying so: each node kind it names (in its kinds, encoding
 *              or actions) is an entity type keyed by the node id, with the context's node fields as properties and
 *              its encoding rules for that kind alone as the type's look; each link kind a relation type, likewise;
 *              each activity kind an occurrence type with the activity fields and the kind's retention.
 */

export const implicitOntology = (context: ManifestContext): Ontology => {
  const kinds = context.kinds, encoding: EncodingProfile | undefined = context.encoding
  const nodeFields = (context.fields?.node ?? []).map(describeField)
  const activityFields = (context.fields?.activity ?? []).map(describeField)
  const actionKinds = (context.actions ?? []).flatMap((action) => typeof action.match?.kind === 'string' ? [action.match.kind] : [])

  const entities = ordered((kinds?.node ?? []).map((k) => k.kind), [...kindsMatched(encoding?.nodes), ...actionKinds]).map((type): EntityType => {
    const declared = kinds?.node?.find((k) => k.kind === type), look = typeRule(encoding?.nodes, type)
    return {
      type, ...(declared?.label ? { label: declared.label } : {}), ...(declared?.plural ? { plural: declared.plural } : {}), key: ['id'], properties: nodeFields,
      ...(look ? { encoding: look } : {}),
    }
  })
  const relations = ordered((kinds?.link ?? []).map((k) => k.kind), kindsMatched(encoding?.links)).map((type): RelationType => {
    const declared = kinds?.link?.find((k) => k.kind === type), look = typeRule(encoding?.links, type)
    return { type, ...(declared?.label ? { label: declared.label } : {}), ...(declared?.inverseLabel ? { inverseLabel: declared.inverseLabel } : {}), ...(look ? { encoding: look } : {}) }
  })
  const occurrences = ordered((kinds?.activity ?? []).map((k) => k.kind), kindsMatched(encoding?.activities)).map((type): OccurrenceType => {
    const declared = kinds?.activity?.find((k) => k.kind === type)
    return {
      type, ...(declared?.label ? { label: declared.label } : {}), ...(declared?.outcome ? { outcome: declared.outcome } : {}), properties: activityFields,
      ...(declared?.retain ? { retain: declared.retain } : {}),
    }
  })
  return { version: EMPTY_ONTOLOGY.version, entities, relations, occurrences }
}

const NESTED = ['layer', 'encoding', 'retain'] as const

// Where both describe something, the winning side's fields override the other's; nested defaults merge key by key.
const patch = <T extends object>(before: T, entry: T, overWins: boolean): T => {
  const [low, high] = overWins ? [before, entry] : [entry, before]
  const merged = { ...low, ...high } as Record<string, unknown>
  NESTED.forEach((key) => {
    const a = (low as Record<string, unknown>)[key], b = (high as Record<string, unknown>)[key]
    if (a && b && typeof a === 'object' && typeof b === 'object') { merged[key] = { ...a, ...b } }
  })
  return merged as T
}

const patchProperties = (base: Property[] | undefined, over: Property[] | undefined, overWins: boolean): Property[] | undefined => {
  if (!base && !over) { return undefined }
  const byKey = new Map<string, Property>()
  ;(base ?? []).forEach((property) => byKey.set(property.key, property))
  ;(over ?? []).forEach((property) => {
    const before = byKey.get(property.key)
    byKey.set(property.key, before ? patch(before, property, overWins) : property)
  })
  return [...byKey.values()]
}

const mergeBy = <T extends object>(keyOf: (entry: T) => string, base: T[], over: T[], overWins: boolean): T[] => {
  const byKey = new Map<string, T>()
  base.forEach((entry) => byKey.set(keyOf(entry), entry))
  over.forEach((entry) => {
    const before = byKey.get(keyOf(entry))
    if (!before) { byKey.set(keyOf(entry), entry); return }
    const merged = patch(before, entry, overWins)
    const properties = patchProperties((before as Typed).properties, (entry as Typed).properties, overWins)
    byKey.set(keyOf(entry), properties ? { ...merged, properties } : merged)
  })
  return [...byKey.values()]
}

const byType = <T extends Typed>(entry: T): string => entry.type

const merge = (base: Ontology, over: Ontology, overWins: boolean): Ontology => ({
  version: overWins ? over.version : base.version,
  entities: mergeBy(byType, base.entities ?? [], over.entities ?? [], overWins),
  relations: mergeBy(byType, base.relations ?? [], over.relations ?? [], overWins),
  occurrences: mergeBy(byType, base.occurrences ?? [], over.occurrences ?? [], overWins),
  intents: mergeBy((intent: Intent) => `${intent.intent} on ${intent.on}`, base.intents ?? [], over.intents ?? [], overWins),
})

/**
 * effectiveOntology
 *
 * @description One ontology for the deployment: every context's implicit ontology, merged by type in the order the
 *              manifests come, so the first context to label or style a type does so everywhere; then the operator's
 *              ontology, which patches types field by field (nested defaults key by key) and adds its own types and
 *              intents. Its version is the operator's.
 */

export const effectiveOntology = (manifests: ReadonlyArray<Manifest>, operator?: Ontology): Ontology => {
  const implicit = manifests.flatMap((manifest) => manifest.contexts.map(implicitOntology))
    .reduce((all, next) => merge(all, next, false), EMPTY_ONTOLOGY)
  return operator ? merge(implicit, operator, true) : implicit
}

// The World's merge rules from the types' properties, with the operator's order of sources.
export const mergeRulesOf = (types: ReadonlyArray<EntityType>, precedence: string[]): MergeRules => {
  const tolerance: Record<string, number> = {}, by: NonNullable<MergeRules['merge']> = {}
  types.flatMap((type) => type.properties ?? []).forEach((property) => {
    if (property.tolerance !== undefined && tolerance[property.key] === undefined) { tolerance[property.key] = property.tolerance }
    if (property.merge && by[property.key] === undefined) { by[property.key] = property.merge }
  })
  return { precedence, ...(Object.keys(tolerance).length ? { tolerance } : {}), ...(Object.keys(by).length ? { merge: by } : {}) }
}
