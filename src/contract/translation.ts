import { z } from './zod'

const Key = z.string().min(1).max(100)

// A JMESPath expression, or a helper call `@name(arg, …)` whose arguments are expressions in turn.
export const ExpressionSchema = z.string().min(1).max(1000)

const Expression = ExpressionSchema

// An entity named by its type and a key read from the item.
export const BindingRefSchema = z.object({ type: Key, key: Expression }).strict()

// Each binding reads a list from the source's answer with `from`, then each item of it.
export const EntityBindingSchema = z.object({
  type: Key,
  from: Expression,
  key: Expression,
  properties: z.record(Key, Expression).optional(),
}).strict()

export const RelationBindingSchema = z.object({
  type: Key,
  from: Expression,
  source: BindingRefSchema,
  target: BindingRefSchema,
}).strict()

// A window turns a fast stream into a count per entity (`countAs`, a property) and at most `sample` occurrences.
export const WindowSchema = z.object({
  seconds: z.number().positive().max(3600),
  sample: z.number().int().nonnegative().max(1000),
  countAs: Key.optional(),
}).strict()

export const OccurrenceBindingSchema = z.object({
  type: Key,
  from: Expression,
  on: z.union([BindingRefSchema, z.object({ from: BindingRefSchema, to: BindingRefSchema }).strict()]),
  // When it happened, as milliseconds since the epoch; without it, when it arrived.
  at: Expression.optional(),
  magnitude: Expression.optional(),
  label: Expression.optional(),
  attrs: z.record(Key, Expression).optional(),
  window: WindowSchema.optional(),
}).strict()

export const TranslationSchema = z.object({
  entities: z.array(EntityBindingSchema).max(50).optional(),
  relations: z.array(RelationBindingSchema).max(50).optional(),
  occurrences: z.array(OccurrenceBindingSchema).max(50).optional(),
}).strict()

export type BindingRef = z.infer<typeof BindingRefSchema>
export type EntityBinding = z.infer<typeof EntityBindingSchema>
export type RelationBinding = z.infer<typeof RelationBindingSchema>
export type OccurrenceBinding = z.infer<typeof OccurrenceBindingSchema>
export type Window = z.infer<typeof WindowSchema>
export type Translation = z.infer<typeof TranslationSchema>

// A table from source keys to the deployment's key, such as one centre two sources name differently.
export const MappingResolverSchema = z.object({
  kind: z.literal('mapping'),
  type: Key,
  table: z.record(z.string().min(1).max(200), z.string().min(1).max(200)),
}).strict()

// Pairs one input's entities with another's by place, time and size, by the rule EMSC's EventID service documents.
export const AssociationResolverSchema = z.object({
  kind: z.literal('association'),
  type: Key,
  between: z.tuple([Key, Key]),
  // The properties holding latitude and longitude in degrees, time in milliseconds, and an optional magnitude.
  properties: z.object({ lat: Key, lon: Key, time: Key, magnitude: Key.optional() }).strict(),
  tolerances: z.object({
    collectDeg: z.number().positive(), collectSec: z.number().positive(), misfitKm: z.number().positive(),
    misfitSec: z.number().positive(), misfitMag: z.number().positive(),
  }).partial().strict().optional(),
}).strict()

// Asks an external matching service, at an operator-named endpoint, which entity of `to` is one of `from`. Its
// answer wins over association; "no counterpart" (an empty answer or `none` status) leaves the entity alone.
export const ServiceResolverSchema = z.object({
  kind: z.literal('service'),
  type: Key,
  from: Key,
  to: Key,
  endpoint: Key,
  // The `from` entity's property sent as `{value}`; without one, its key as the source gave it.
  send: Key.optional(),
  // Ask only about entities whose property is at least this.
  when: z.object({ property: Key, atLeast: z.number() }).strict().optional(),
  // From the service's answer: the counterpart's identifier, and how far apart the two are.
  answer: z.object({ key: z.string().min(1).max(1000), misfit: z.string().min(1).max(1000).optional() }).strict(),
  // The `to` entity's property that holds that identifier; without one, its key.
  matchOn: Key.optional(),
  none: z.array(z.number().int().min(100).max(599)).max(10).optional(),
}).strict()

export const ResolverSchema = z.discriminatedUnion('kind', [MappingResolverSchema, AssociationResolverSchema, ServiceResolverSchema])

export type MappingResolver = z.infer<typeof MappingResolverSchema>
export type AssociationResolver = z.infer<typeof AssociationResolverSchema>
export type ServiceResolver = z.infer<typeof ServiceResolverSchema>
export type Resolver = z.infer<typeof ResolverSchema>

// How one input performs an intent: an operator-named endpoint, whose URL may read the target and the intent's
// params (`{=expression}`), and bindings for what it answers.
export const OperationSchema = z.object({
  intent: Key,
  endpoint: Key,
  translate: TranslationSchema,
  timeoutMs: z.number().int().positive().max(60000).optional(),
}).strict()

export type Operation = z.infer<typeof OperationSchema>
