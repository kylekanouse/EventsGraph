import { z } from './zod'
import { LinkRuleSchema, NodeRuleSchema } from './encoding'
import { ParamsSchemaSchema } from './params'
import { FieldShape, OutcomeSchema, describeField, healthNeedsRole } from './semantics'

const Key = z.string().min(1).max(100)

const Label = z.string().min(1).max(200)

export const SemVerSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'a semantic version such as 1.0.0')

// A field descriptor, plus how sources' values for it combine and what its values mean.
// merge: which source's value is shown (precedence, the default, follows the operator's order of sources; latest is
// the last source to report). tolerance: how far numbers may differ before the sources are said to disagree.
export const PropertySchema = z.object({
  ...FieldShape,
  merge: z.enum(['precedence', 'latest', 'max', 'min']).optional(),
  tolerance: z.number().nonnegative().optional(),
  values: z.record(z.string().max(200), z.string().min(1).max(100)).optional(),
}).strict().refine(healthNeedsRole, { message: 'a health map needs role "health"' })

const Properties = z.array(PropertySchema).max(100)

const checkProperties = (properties: Array<{ key: string, role?: string }> | undefined, ctx: z.RefinementCtx): void => {
  const seen = new Set<string>()
  ;(properties ?? []).forEach((property, i) => {
    if (seen.has(property.key)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['properties', i], message: `property ${property.key} appears twice` }) }
    seen.add(property.key)
  })
  if ((properties ?? []).filter((property) => property.role === 'health').length > 1) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['properties'], message: 'at most one health property' })
  }
}

// A thing that persists and can change. `key` names the properties that identify one; the graph's node id is `id`.
export const EntityTypeSchema = z.object({
  type: Key,
  label: Label.optional(),
  plural: Label.optional(),
  key: z.array(Key).min(1).max(8),
  properties: Properties.optional(),
  // How the type's automatic layer starts, and how its entities look wherever they come from.
  layer: z.object({ label: Label.optional(), hidden: z.boolean().optional() }).strict().optional(),
  encoding: NodeRuleSchema.omit({ match: true }).optional(),
}).strict().superRefine((entity, ctx) => checkProperties(entity.properties, ctx))

export const RelationTypeSchema = z.object({
  type: Key,
  label: Label.optional(),
  inverseLabel: Label.optional(),
  from: Key.optional(),
  to: Key.optional(),
  // never: the relation's layer starts hidden.
  display: z.enum(['always', 'never']).optional(),
  encoding: LinkRuleSchema.omit({ match: true }).optional(),
}).strict()

// A thing that happens once, on an entity or between two.
export const OccurrenceTypeSchema = z.object({
  type: Key,
  label: Label.optional(),
  outcome: OutcomeSchema.optional(),
  on: z.union([Key, z.object({ from: Key, to: Key }).strict()]).optional(),
  properties: Properties.optional(),
  // How many of these a stream keeps, and for how long: the newest `count`, none older than `ageSec`.
  retain: z.object({ count: z.number().int().positive().max(100000).optional(), ageSec: z.number().positive().max(30 * 86400).optional() }).strict().optional(),
}).strict().superRefine((occurrence, ctx) => checkProperties(occurrence.properties, ctx))

// Something a viewer or agent may ask of an entity of type `on`. Declared here; run through actions until intents
// route to sources. scope: whose world a read's answer joins, the asking viewer's (the default) or everyone's.
export const IntentSchema = z.object({
  intent: Key,
  on: Key,
  label: Label,
  description: z.string().max(500).optional(),
  effect: z.enum(['navigate', 'read', 'write']),
  scope: z.enum(['viewer', 'shared']).optional(),
  params: ParamsSchemaSchema.optional(),
  result: z.enum(['details', 'facts', 'message']).optional(),
  confirm: z.string().min(1).max(300).optional(),
  // How a read fans out over the sources contributing to the entity: the owner only, all of them, or in turn.
  decomposition: z.enum(['owner', 'all', 'sequence']).optional(),
}).strict().refine((intent) => intent.effect !== 'write' || !!intent.confirm, { message: 'a write intent says what the viewer agrees to (confirm)' })

const unique = <T extends { type: string }>(list: T[] | undefined, path: string, ctx: z.RefinementCtx): void => {
  const seen = new Set<string>()
  ;(list ?? []).forEach(({ type }, i) => {
    if (seen.has(type)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path, i], message: `type ${type} appears twice` }) }
    seen.add(type)
  })
}

export const OntologySchema = z.object({
  version: SemVerSchema,
  entities: z.array(EntityTypeSchema).max(500).optional(),
  relations: z.array(RelationTypeSchema).max(500).optional(),
  occurrences: z.array(OccurrenceTypeSchema).max(500).optional(),
  intents: z.array(IntentSchema).max(500).optional(),
}).strict().superRefine((ontology, ctx) => {
  unique(ontology.entities, 'entities', ctx)
  unique(ontology.relations, 'relations', ctx)
  unique(ontology.occurrences, 'occurrences', ctx)
  unique(ontology.intents?.map((intent) => ({ type: `${intent.intent} on ${intent.on}` })), 'intents', ctx)
})

export type EntityType = z.infer<typeof EntityTypeSchema>
export type RelationType = z.infer<typeof RelationTypeSchema>
export type OccurrenceType = z.infer<typeof OccurrenceTypeSchema>
export type Intent = z.infer<typeof IntentSchema>
export type Property = z.infer<typeof PropertySchema>
export type Ontology = z.infer<typeof OntologySchema>

export const EMPTY_ONTOLOGY: Ontology = { version: '0.0.0', entities: [], relations: [], occurrences: [] }

export const entityType = (ontology: Ontology | undefined, type: string | undefined): EntityType | undefined =>
  type === undefined ? undefined : ontology?.entities?.find((entity) => entity.type === type)

export const relationType = (ontology: Ontology | undefined, type: string | undefined): RelationType | undefined =>
  type === undefined ? undefined : ontology?.relations?.find((relation) => relation.type === type)

export const occurrenceType = (ontology: Ontology | undefined, type: string | undefined): OccurrenceType | undefined =>
  type === undefined ? undefined : ontology?.occurrences?.find((occurrence) => occurrence.type === type)

// A type's own properties first, then the context's descriptors for keys the type does not describe.
export const propertiesOf = (type: { properties?: Property[] } | undefined, declared: ReadonlyArray<Parameters<typeof describeField>[0]> | undefined): Property[] => {
  const own = type?.properties ?? []
  const keys = new Set(own.map((property) => property.key))
  return [...own, ...(declared ?? []).map(describeField).filter((field) => !keys.has(field.key))]
}

/**
 * retained
 *
 * @description What a stream keeps under its occurrence types' retention: for each type with a rule, none older than
 *              `ageSec` before `now` and only the newest `count`, items being oldest first. Types without a rule, and
 *              items `read` cannot place, keep everything; order is kept.
 */

export const retained = <T>(items: ReadonlyArray<T>, ontology: Ontology | undefined, now: number, read: (item: T) => { kind: string, at: number } | undefined): T[] => {
  const rules = new Map((ontology?.occurrences ?? []).flatMap((type) => type.retain ? [[type.type, type.retain] as const] : []))
  if (!rules.size) { return [...items] }
  const seen = new Map<string, number>()
  const keep = items.map(() => true)
  for (let i = items.length - 1; i >= 0; i--) {
    const item = read(items[i]), rule = item && rules.get(item.kind)
    if (!item || !rule) { continue }
    const count = (seen.get(item.kind) ?? 0) + 1
    seen.set(item.kind, count)
    if ((rule.ageSec !== undefined && (now - item.at) / 1000 > rule.ageSec) || (rule.count !== undefined && count > rule.count)) { keep[i] = false }
  }
  return items.filter((_item, i) => keep[i])
}
