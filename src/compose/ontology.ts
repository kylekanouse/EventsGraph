import {
  EMPTY_ONTOLOGY, EntityType, FieldDescriptor, Manifest, ManifestContext, OccurrenceType, Ontology, RelationType, describeField,
} from '../contract'

type Typed = { type: string, properties?: FieldDescriptor[] }

const kindsMatched = (rules: ReadonlyArray<{ match?: Record<string, unknown> }> | undefined): string[] =>
  (rules ?? []).flatMap((rule) => typeof rule.match?.kind === 'string' ? [rule.match.kind] : [])

const ordered = (declared: string[], matched: string[]): string[] => [...new Set([...declared, ...matched])]

/**
 * implicitOntology
 *
 * @description The ontology a context declares without saying so: each node kind it names (in its kinds, encoding
 *              or actions) is an entity type keyed by the node id, with the context's node fields as properties; each
 *              link kind a relation type; each activity kind an occurrence type with the activity fields.
 */

export const implicitOntology = (context: ManifestContext): Ontology => {
  const kinds = context.kinds, encoding = context.encoding
  const nodeFields = (context.fields?.node ?? []).map(describeField)
  const activityFields = (context.fields?.activity ?? []).map(describeField)
  const actionKinds = (context.actions ?? []).flatMap((action) => typeof action.match?.kind === 'string' ? [action.match.kind] : [])

  const entities = ordered((kinds?.node ?? []).map((k) => k.kind), [...kindsMatched(encoding?.nodes), ...actionKinds]).map((type): EntityType => {
    const declared = kinds?.node?.find((k) => k.kind === type)
    return { type, ...(declared?.label ? { label: declared.label } : {}), ...(declared?.plural ? { plural: declared.plural } : {}), key: ['id'], properties: nodeFields }
  })
  const relations = ordered((kinds?.link ?? []).map((k) => k.kind), kindsMatched(encoding?.links)).map((type): RelationType => {
    const declared = kinds?.link?.find((k) => k.kind === type)
    return { type, ...(declared?.label ? { label: declared.label } : {}), ...(declared?.inverseLabel ? { inverseLabel: declared.inverseLabel } : {}) }
  })
  const occurrences = ordered((kinds?.activity ?? []).map((k) => k.kind), kindsMatched(encoding?.activities)).map((type): OccurrenceType => {
    const declared = kinds?.activity?.find((k) => k.kind === type)
    return { type, ...(declared?.label ? { label: declared.label } : {}), ...(declared?.outcome ? { outcome: declared.outcome } : {}), properties: activityFields }
  })
  return { version: EMPTY_ONTOLOGY.version, entities, relations, occurrences }
}

// Properties merge by key; where both describe a key, the winning side's fields override the other's.
const patchProperties = (base: FieldDescriptor[] | undefined, over: FieldDescriptor[] | undefined, overWins: boolean): FieldDescriptor[] | undefined => {
  if (!base && !over) { return undefined }
  const byKey = new Map<string, FieldDescriptor>()
  ;(base ?? []).forEach((property) => byKey.set(property.key, property))
  ;(over ?? []).forEach((property) => {
    const before = byKey.get(property.key)
    byKey.set(property.key, before ? (overWins ? { ...before, ...property } : { ...property, ...before }) : property)
  })
  return [...byKey.values()]
}

const mergeTypes = <T extends Typed>(base: T[], over: T[], overWins: boolean): T[] => {
  const byType = new Map<string, T>()
  base.forEach((entry) => byType.set(entry.type, entry))
  over.forEach((entry) => {
    const before = byType.get(entry.type)
    if (!before) { byType.set(entry.type, entry); return }
    const merged = overWins ? { ...before, ...entry } : { ...entry, ...before }
    const properties = patchProperties(before.properties, entry.properties, overWins)
    byType.set(entry.type, properties ? { ...merged, properties } : merged)
  })
  return [...byType.values()]
}

const merge = (base: Ontology, over: Ontology, overWins: boolean): Ontology => ({
  version: overWins ? over.version : base.version,
  entities: mergeTypes(base.entities ?? [], over.entities ?? [], overWins),
  relations: mergeTypes(base.relations ?? [], over.relations ?? [], overWins),
  occurrences: mergeTypes(base.occurrences ?? [], over.occurrences ?? [], overWins),
})

/**
 * effectiveOntology
 *
 * @description One ontology for the deployment: every context's implicit ontology, merged by type in the order the
 *              manifests come, so the first context to label a type labels it everywhere; then the operator's
 *              ontology, which patches types field by field and adds its own. Its version is the operator's.
 */

export const effectiveOntology = (manifests: ReadonlyArray<Manifest>, operator?: Ontology): Ontology => {
  const implicit = manifests.flatMap((manifest) => manifest.contexts.map(implicitOntology))
    .reduce((all, next) => merge(all, next, false), EMPTY_ONTOLOGY)
  return operator ? merge(implicit, operator, true) : implicit
}
