import { z } from 'zod'
import { FieldDescriptor, FieldDescriptorSchema, OutcomeSchema, describeField } from './semantics'

const Key = z.string().min(1).max(100)

const Label = z.string().min(1).max(200)

export const SemVerSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'a semantic version such as 1.0.0')

const Properties = z.array(FieldDescriptorSchema).max(100)

const checkProperties = (properties: FieldDescriptor[] | undefined, ctx: z.RefinementCtx): void => {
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
}).strict().superRefine((entity, ctx) => checkProperties(entity.properties, ctx))

export const RelationTypeSchema = z.object({
  type: Key,
  label: Label.optional(),
  inverseLabel: Label.optional(),
  from: Key.optional(),
  to: Key.optional(),
}).strict()

// A thing that happens once, on an entity or between two.
export const OccurrenceTypeSchema = z.object({
  type: Key,
  label: Label.optional(),
  outcome: OutcomeSchema.optional(),
  properties: Properties.optional(),
}).strict().superRefine((occurrence, ctx) => checkProperties(occurrence.properties, ctx))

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
}).strict().superRefine((ontology, ctx) => {
  unique(ontology.entities, 'entities', ctx)
  unique(ontology.relations, 'relations', ctx)
  unique(ontology.occurrences, 'occurrences', ctx)
})

export type EntityType = z.infer<typeof EntityTypeSchema>
export type RelationType = z.infer<typeof RelationTypeSchema>
export type OccurrenceType = z.infer<typeof OccurrenceTypeSchema>
export type Ontology = z.infer<typeof OntologySchema>

export const EMPTY_ONTOLOGY: Ontology = { version: '0.0.0', entities: [], relations: [], occurrences: [] }

export const entityType = (ontology: Ontology | undefined, type: string | undefined): EntityType | undefined =>
  type === undefined ? undefined : ontology?.entities?.find((entity) => entity.type === type)

export const relationType = (ontology: Ontology | undefined, type: string | undefined): RelationType | undefined =>
  type === undefined ? undefined : ontology?.relations?.find((relation) => relation.type === type)

export const occurrenceType = (ontology: Ontology | undefined, type: string | undefined): OccurrenceType | undefined =>
  type === undefined ? undefined : ontology?.occurrences?.find((occurrence) => occurrence.type === type)

// A type's own properties first, then the context's descriptors for keys the type does not describe.
export const propertiesOf = (type: { properties?: FieldDescriptor[] } | undefined, declared: ReadonlyArray<Parameters<typeof describeField>[0]> | undefined): FieldDescriptor[] => {
  const own = type?.properties ?? []
  const keys = new Set(own.map((property) => property.key))
  return [...own, ...(declared ?? []).map(describeField).filter((field) => !keys.has(field.key))]
}
