import {
  EMPTY_ONTOLOGY, EntityType, FieldDescriptor, Intent, Manifest, ManifestContext, OccurrenceType, Ontology, Property, RelationType, SourceDeclaration,
  disclosureOf, describeField, intentKey, meaningOf,
} from '../contract'
import type { MergeRules } from './World'

type Typed = { type: string, properties?: Property[] }

const ordered = (declared: string[], matched: string[]): string[] => [...new Set([...declared, ...matched])]

const withMagnitude = (fields: FieldDescriptor[], magnitude: FieldDescriptor | undefined): FieldDescriptor[] => {
  if (!magnitude) { return fields }
  const own = fields.find((field) => field.key === magnitude.key)
  if (!own) { return [...fields, magnitude] }
  if (meaningOf(own)) { return fields }
  const show = disclosureOf(own)
  return fields.map((field) => field === own ? { ...own, ...magnitude, ...(show ? { show } : {}) } : field)
}

/**
 * implicitOntology
 *
 * @description The ontology a context declares without saying so: each node kind it names (in its kinds or actions)
 *              is an entity type keyed by the node id, with the context's node fields as properties and the kind's
 *              magnitude; each link kind a relation type; each activity kind an occurrence type with the activity
 *              fields, the kind's retention and its meaning.
 */

export const implicitOntology = (context: ManifestContext): Ontology => {
  const kinds = context.kinds
  const nodeFields = (context.fields?.node ?? []).map(describeField)
  const activityFields = (context.fields?.activity ?? []).map(describeField)
  const actionKinds = (context.intents ?? []).flatMap((intent) => (intent.target ?? 'node') === 'node' && intent.on ? [intent.on] : [])

  const entities = ordered((kinds?.node ?? []).map((k) => k.kind), actionKinds).map((type): EntityType => {
    const declared = kinds?.node?.find((k) => k.kind === type)
    const own = declared?.fields ? nodeFields.filter((field) => declared.fields?.includes(field.key)) : nodeFields
    const stated = declared?.magnitude ? { key: declared.magnitude.from, role: 'magnitude' as const, ...(declared.magnitude.scale ? { scale: declared.magnitude.scale } : {}), ...(declared.magnitude.domain ? { domain: declared.magnitude.domain } : {}) } : undefined
    const properties = withMagnitude(own, stated)
    return { type, ...(declared?.label ? { label: declared.label } : {}), ...(declared?.plural ? { plural: declared.plural } : {}), key: ['id'], properties }
  })
  const relations = (kinds?.link ?? []).map((k) => k.kind).map((type): RelationType => {
    const declared = kinds?.link?.find((k) => k.kind === type)
    return { type, ...(declared?.label ? { label: declared.label } : {}), ...(declared?.inverseLabel ? { inverseLabel: declared.inverseLabel } : {}), ...(declared?.closeness ? { closeness: declared.closeness } : {}) }
  })
  const occurrences = (kinds?.activity ?? []).map((k) => k.kind).map((type): OccurrenceType => {
    const declared = kinds?.activity?.find((k) => k.kind === type)
    const meaning = declared ? { salience: declared.salience, direction: declared.direction, pairs: declared.pairs, magnitude: declared.magnitude } : {}
    return {
      type, ...(declared?.label ? { label: declared.label } : {}), ...(declared?.outcome ? { outcome: declared.outcome } : {}), properties: activityFields,
      ...(declared?.retain ? { retain: declared.retain } : {}),
      ...Object.fromEntries(Object.entries(meaning).filter(([, value]) => value !== undefined)),
    }
  })
  const intents = (context.intents ?? []).filter((intent) => intent.on !== undefined)
  return { version: EMPTY_ONTOLOGY.version, entities, relations, occurrences, ...(intents.length ? { intents } : {}) }
}

const NESTED = ['layer', 'layout', 'retain'] as const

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
  intents: mergeBy((intent: Intent) => intentKey(intent), base.intents ?? [], over.intents ?? [], overWins),
  ...(base.sources || over.sources ? { sources: mergeBy((source: SourceDeclaration) => source.source, base.sources ?? [], over.sources ?? [], overWins) } : {}),
})

/**
 * effectiveOntology
 *
 * @description One ontology for the deployment: every context's implicit ontology, merged by type in the order the
 *              manifests come, so the first context to label a type does so everywhere; then the operator's
 *              ontology, which patches types field by field (nested defaults key by key) and adds its own types and
 *              intents. Its version is the operator's. Between them, the system's own ontology for the sources it
 *              ships patches the types those sources name, and adds none.
 */

export const effectiveOntology = (manifests: ReadonlyArray<Manifest>, operator?: Ontology, system?: Ontology): Ontology => {
  const implicit = manifests.flatMap((manifest) => manifest.contexts.map(implicitOntology))
    .reduce((all, next) => merge(all, next, false), EMPTY_ONTOLOGY)
  const present = (types: ReadonlyArray<{ type: string }> | undefined): Set<string> => new Set((types ?? []).map((t) => t.type))
  const [entities, relations] = [present(implicit.entities), present(implicit.relations)]
  const curated = system
    ? merge(implicit, { version: implicit.version, entities: (system.entities ?? []).filter((t) => entities.has(t.type)), relations: (system.relations ?? []).filter((t) => relations.has(t.type)), ...(system.sources ? { sources: system.sources } : {}) }, true)
    : implicit
  return operator ? merge(curated, operator, true) : curated
}

// A viewer's own proposals, beneath what the deployment declares: they add types and properties, never override them.
export const withProposals = (base: Ontology | undefined, proposals: ReadonlyArray<Ontology>): Ontology | undefined =>
  proposals.length ? proposals.reduce((all, proposal) => merge(all, proposal, false), base ?? EMPTY_ONTOLOGY) : base

// The World's merge rules from the types' properties, with the operator's order of sources.
export const mergeRulesOf = (types: ReadonlyArray<EntityType>, precedence: string[]): MergeRules => {
  const tolerance: Record<string, number> = {}, by: NonNullable<MergeRules['merge']> = {}
  types.flatMap((type) => type.properties ?? []).forEach((property) => {
    if (property.tolerance !== undefined && tolerance[property.key] === undefined) { tolerance[property.key] = property.tolerance }
    if (property.merge && by[property.key] === undefined) { by[property.key] = property.merge }
  })
  return { precedence, ...(Object.keys(tolerance).length ? { tolerance } : {}), ...(Object.keys(by).length ? { merge: by } : {}) }
}
