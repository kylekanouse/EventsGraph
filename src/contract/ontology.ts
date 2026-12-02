import { z } from './zod'
import { ParamsSchemaSchema } from './params'
import { MatchSchema } from './encoding'
import { UriTemplateSchema } from './actions'
import { DEFAULT_LIMITS } from './schemas'
import { CLOSENESS, FieldShape, MEANING_ROLES, OccurrenceMeaningShape, OutcomeSchema, RetainSchema, checkField, describeField } from './semantics'

const Key = z.string().min(1).max(100)

const Label = z.string().min(1).max(200)

const Text = z.string().max(DEFAULT_LIMITS.maxTextLength)

export const SemVerSchema = z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, 'a semantic version such as 1.0.0')

// A field descriptor, plus how sources' values for it combine and what its values mean.
// merge: which source's value is shown (precedence, the default, follows the operator's order of sources; latest is
// the last source to report). tolerance: how far numbers may differ before the sources are said to disagree.
export const PropertySchema = z.object({
  ...FieldShape,
  merge: z.enum(['precedence', 'latest', 'max', 'min']).optional(),
  tolerance: z.number().nonnegative().optional(),
  values: z.record(z.string().max(200), z.string().min(1).max(100)).optional(),
  // Each nominal value's identity slot, where the type's fill shows this property.
  slots: z.record(z.string().max(200), z.number().int().min(1).max(64)).optional(),
}).strict().superRefine(checkField)

const Properties = z.array(PropertySchema).max(100)

const Identity = z.number().int().min(1).max(64)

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
  // The type's slot in the identity palette and voice set; without one, a hash of the type name.
  identity: Identity.optional(),
  // A nominal property whose values take the type's fill in place of its identity, one slot per value.
  fill: Key.optional(),
  // How much attention the viewer's own occurrences for a change of this type's health ask for.
  transitions: z.enum(['notable', 'major']).optional(),
  // The type's slot in the voice set, where it differs from its identity slot.
  voice: Identity.optional(),
  // The things are known by colour (transit lines, parties): a node's own `color` is drawn. Operator only.
  nativeColours: z.boolean().optional(),
  // The operator's say over facets: some never shown, some required (missing ingredients are reported as gaps), and
  // for a role several of the type's fields share, the one that carries it.
  facets: z.object({
    withhold: z.array(Key).max(32).optional(),
    require: z.array(Key).max(32).optional(),
    pair: z.partialRecord(z.enum(MEANING_ROLES), Key).optional(),
  }).strict().optional(),
  // The operator's repulsion for the type's bodies, over the one drawn size gives.
  layout: z.object({ charge: z.number().finite().min(-10000).max(0) }).partial().strict().optional(),
}).strict().superRefine((entity, ctx) => checkProperties(entity.properties, ctx))

export const RelationTypeSchema = z.object({
  type: Key,
  label: Label.optional(),
  inverseLabel: Label.optional(),
  from: Key.optional(),
  to: Key.optional(),
  // never: the relation's layer starts hidden.
  display: z.enum(['always', 'never']).optional(),
  identity: Identity.optional(),
  closeness: z.enum(CLOSENESS).optional(),
  // The operator's rest length for the relation, over the one closeness gives.
  layout: z.object({ distance: z.number().finite().positive().max(10000) }).partial().strict().optional(),
}).strict()

// A thing that happens once, on an entity or between two.
export const OccurrenceTypeSchema = z.object({
  type: Key,
  label: Label.optional(),
  outcome: OutcomeSchema.optional(),
  on: z.union([Key, z.object({ from: Key, to: Key }).strict()]).optional(),
  properties: Properties.optional(),
  retain: RetainSchema.optional(),
  ...OccurrenceMeaningShape,
}).strict().superRefine((occurrence, ctx) => checkProperties(occurrence.properties, ctx))

// Something a viewer or agent may ask: of a node (the default), a link or the whole scene; `on` narrows it to one type
// and `match` to entities whose fields hold given values. A context declares the intents its source runs; the
// ontology declares those a composite runs over several sources. scope: whose world a read's answer joins, the
// asking viewer's (the default) or everyone's.
export const IntentSchema = z.object({
  intent: Key,
  label: Label,
  description: Text.optional(),
  target: z.enum(['node', 'link', 'scene']).optional(),
  on: Key.optional(),
  match: MatchSchema.optional(),
  effect: z.enum(['navigate', 'read', 'write']),
  // Navigate only: an RFC 6570 level 1 template whose scheme and host are literal.
  url: UriTemplateSchema.optional(),
  scope: z.enum(['viewer', 'shared']).optional(),
  params: ParamsSchemaSchema.optional(),
  // details: a document for the inspector; facts: what was found joins the world; delta: applied to the asking
  // viewer's scene; message: a line of text.
  result: z.enum(['details', 'facts', 'delta', 'message']).optional(),
  confirm: Text.optional(),
  // How a read fans out over the sources contributing to the entity: the owner only, all of them, or in turn.
  decomposition: z.enum(['owner', 'all', 'sequence']).optional(),
}).strict().superRefine((intent, ctx) => {
  const issue = (message: string): void => { ctx.addIssue({ code: z.ZodIssueCode.custom, message }) }
  if (intent.effect === 'navigate') {
    if (!intent.url) { issue('a navigate intent needs a url') }
    if (intent.params || intent.result) { issue('a navigate intent runs in the browser, so it takes neither params nor result') }
  } else if (intent.url) { issue('only a navigate intent has a url') }
  if (intent.effect === 'write' && !intent.confirm) { issue('a write intent says what the viewer agrees to (confirm)') }
  if (intent.target === 'scene' && (intent.on || intent.match)) { issue('a scene intent runs on no entity, so it names no type or match') }
  if (intent.intent === 'describe' && (intent.effect !== 'read' || intent.result !== 'details' || intent.target === 'scene')) {
    issue('describe is reserved: a read on a node or link whose result is details')
  }
})

const unique = <T extends { type: string }>(list: T[] | undefined, path: string, ctx: z.RefinementCtx): void => {
  const seen = new Set<string>()
  ;(list ?? []).forEach(({ type }, i) => {
    if (seen.has(type)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path, i], message: `type ${type} appears twice` }) }
    seen.add(type)
  })
}

// A source as curation names it: how it reads, and its identity slot where its marks are drawn.
export const SourceDeclarationSchema = z.object({ source: Key, label: Label.optional(), identity: Identity.optional() }).strict()

// A pair names an occurrence type that exists, and both have directions, opposite ones.
export const pairProblems = (occurrences: ReadonlyArray<{ type: string, direction?: string, pairs?: string }>): Array<{ index: number, message: string }> =>
  occurrences.flatMap((occurrence, index) => {
    if (occurrence.pairs === undefined) { return [] }
    const other = occurrences.find((candidate) => candidate.type === occurrence.pairs)
    if (!other) { return [{ index, message: `${occurrence.type} pairs with ${occurrence.pairs}, which is not an occurrence type` }] }
    if (!occurrence.direction || !other.direction || occurrence.direction === other.direction) {
      return [{ index, message: `${occurrence.type} and ${occurrence.pairs} pair only as an onset and a recovery` }]
    }
    return []
  })

const checkPairs = (occurrences: ReadonlyArray<{ type: string, direction?: string, pairs?: string }>, ctx: z.RefinementCtx): void => {
  pairProblems(occurrences).forEach(({ index, message }) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['occurrences', index, 'pairs'], message }))
}

export const OntologySchema = z.object({
  version: SemVerSchema,
  entities: z.array(EntityTypeSchema).max(500).optional(),
  relations: z.array(RelationTypeSchema).max(500).optional(),
  occurrences: z.array(OccurrenceTypeSchema).max(500).optional(),
  intents: z.array(IntentSchema).max(500).optional(),
  sources: z.array(SourceDeclarationSchema).max(200).optional(),
}).strict().superRefine((ontology, ctx) => {
  unique(ontology.entities, 'entities', ctx)
  unique(ontology.relations, 'relations', ctx)
  unique(ontology.occurrences, 'occurrences', ctx)
  unique(ontology.intents?.map((intent) => ({ type: intentKey(intent) })), 'intents', ctx)
  checkPairs(ontology.occurrences ?? [], ctx)
  unique(ontology.sources?.map((source) => ({ type: source.source })), 'sources', ctx)
})

export type EntityType = z.infer<typeof EntityTypeSchema>
export type RelationType = z.infer<typeof RelationTypeSchema>
export type OccurrenceType = z.infer<typeof OccurrenceTypeSchema>
export type Intent = z.infer<typeof IntentSchema>

// An intent is one per id and what it runs on, so two types may each declare their own `nearby`.
export const intentKey = (intent: Pick<Intent, 'intent' | 'on' | 'target'>): string => `${intent.intent} on ${intent.on ?? intent.target ?? 'node'}`

const valueAt = (entity: Record<string, unknown>, path: string): unknown =>
  path.startsWith('attrs.') ? (entity.attrs as Record<string, unknown> | undefined)?.[path.slice(6)] : entity[path]

// Whether an intent runs on this target: its kind of target, its type, and every value its match names.
export const appliesTo = (intent: Pick<Intent, 'target' | 'on' | 'match'>, target: 'node' | 'link' | 'scene', entity?: Record<string, unknown>): boolean =>
  (intent.target ?? 'node') === target
  && (intent.on === undefined || entity?.kind === intent.on)
  && Object.entries(intent.match ?? {}).every(([path, value]) => entity !== undefined && valueAt(entity, path) === value)
export type Property = z.infer<typeof PropertySchema>
export type Ontology = z.infer<typeof OntologySchema>
export type SourceDeclaration = z.infer<typeof SourceDeclarationSchema>

export const EMPTY_ONTOLOGY: Ontology = { version: '0.0.0', entities: [], relations: [], occurrences: [] }

export const entityType = (ontology: Ontology | undefined, type: string | undefined): EntityType | undefined =>
  type === undefined ? undefined : ontology?.entities?.find((entity) => entity.type === type)

export const relationType = (ontology: Ontology | undefined, type: string | undefined): RelationType | undefined =>
  type === undefined ? undefined : ontology?.relations?.find((relation) => relation.type === type)

export const sourceDeclaration = (ontology: Ontology | undefined, source: string): SourceDeclaration | undefined =>
  ontology?.sources?.find((entry) => entry.source === source)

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
