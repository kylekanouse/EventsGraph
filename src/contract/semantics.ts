import { z } from './zod'
import { LocalUrlSchema } from './encoding'

const Key = z.string().min(1).max(100)

const Label = z.string().min(1).max(200)

// One scale for every source, so the viewer can draw health the same way whatever sent it.
export const HealthSchema = z.enum(['ok', 'warning', 'critical', 'unknown', 'inactive'])

export const OutcomeSchema = z.enum(['ok', 'warning', 'error'])

// What a field means to the language: closed, and grown only with the facet catalogue. group: entities sharing the
// value belong together. position: the value places the entity in a space. magnitude: the type's one measure.
export const MEANING_ROLES = ['health', 'group', 'position', 'identifier', 'magnitude'] as const

// How prominent a field is in panels.
export const DISCLOSURES = ['primary', 'secondary', 'detail', 'hidden'] as const

// `role` also accepts a disclosure, the older spelling of `show`.
export const ROLES = ['health', 'primary', 'secondary', 'group', 'detail', 'position', 'identifier', 'hidden', 'magnitude'] as const

// Which dimension a position is, so a space can use it without naming the field. Latitude and longitude are degrees;
// value is a place on a number line, any finite number.
export const COORDINATES = ['latitude', 'longitude', 'height', 'level', 'time', 'value'] as const

const Range = z.tuple([z.number().finite(), z.number().finite()])

export const FieldShape = {
  key: Key,
  label: z.string().max(100).optional(),
  type: z.enum(['string', 'number', 'boolean', 'time']).optional(),
  unit: z.string().max(20).optional(),
  format: z.enum(['number', 'percent', 'duration', 'bytes', 'time']).optional(),
  role: z.enum(ROLES).optional(),
  show: z.enum(DISCLOSURES).optional(),
  coordinate: z.enum(COORDINATES).optional(),
  // Maps the field's values to the health scale.
  health: z.record(z.string().max(200), HealthSchema).optional(),
  // How a magnitude's values normalise to 0..1.
  scale: z.enum(['linear', 'sqrt', 'log']).optional(),
  domain: Range.optional(),
}

type Described = { role?: string, health?: unknown, coordinate?: unknown, scale?: unknown, domain?: unknown }

export const healthNeedsRole = (field: Described): boolean => field.health === undefined || field.role === 'health'

// Each meaning-specific key belongs with its role, so a key never says something its role does not.
export const fieldProblems = (field: Described): string[] => [
  ...(healthNeedsRole(field) ? [] : ['a health map needs role "health"']),
  ...(field.coordinate === undefined || field.role === 'position' ? [] : ['a coordinate needs role "position"']),
  ...((field.scale === undefined && field.domain === undefined) || field.role === 'magnitude' ? [] : ['a scale or domain needs role "magnitude"']),
]

export const checkField = (field: Described, ctx: z.RefinementCtx): void => {
  fieldProblems(field).forEach((message) => ctx.addIssue({ code: z.ZodIssueCode.custom, message }))
}

export const FieldDescriptorSchema = z.object(FieldShape).strict().superRefine(checkField)

// A field is named by its key alone, or described.
export const FieldRefSchema = z.union([Key, FieldDescriptorSchema])

// `hidden` kinds start hidden; the viewer can show them.
// How close a relation holds its ends: a closed scale, so a layout reads one meaning for every source.
export const CLOSENESS = ['tight', 'close', 'normal', 'loose'] as const

// The field a kind measures itself by, and how its values normalise to 0..1.
export const KindMagnitudeSchema = z.object({ from: Key, scale: z.enum(['linear', 'sqrt', 'log']).optional(), domain: Range.optional() }).strict()

// `fields`: which of the context's node fields this kind has; without it, every one. `magnitude`: its one measure.
export const NodeKindSchema = z.object({
  kind: Key, label: Label.optional(), plural: Label.optional(), icon: LocalUrlSchema.optional(), hidden: z.boolean().optional(),
  fields: z.array(Key).max(100).optional(), magnitude: KindMagnitudeSchema.optional(),
}).strict()

// `label` reads from the source ("calls"), `inverseLabel` from the target ("called by").
export const LinkKindSchema = z.object({ kind: Key, label: Label.optional(), inverseLabel: Label.optional(), closeness: z.enum(CLOSENESS).optional() }).strict()

// How many of an occurrence a stream keeps, and for how long: the newest `count`, none older than `ageSec`.
export const RetainSchema = z.object({ count: z.number().int().positive().max(100000).optional(), ageSec: z.number().positive().max(30 * 86400).optional() }).strict()

// How much attention an occurrence asks for, and whether it starts or ends a condition: closed scales.
export const SALIENCES = ['routine', 'notable', 'major'] as const

export const DIRECTIONS = ['onset', 'recovery'] as const

export const SalienceLevelSchema = z.enum(SALIENCES)

// A salience, or one read from a number field by thresholds: each step's salience applies from its value up.
export const SalienceSchema = z.union([
  SalienceLevelSchema,
  z.object({ from: Key, steps: z.array(z.tuple([z.number().finite(), SalienceLevelSchema])).min(1).max(3) }).strict(),
])

// What an occurrence means beyond its outcome. pairs: the occurrence type of the opposite direction for the same
// condition. magnitude: the field it measures itself by.
export const OccurrenceMeaningShape = {
  salience: SalienceSchema.optional(),
  direction: z.enum(DIRECTIONS).optional(),
  pairs: Key.optional(),
  magnitude: KindMagnitudeSchema.optional(),
}

export const ActivityKindSchema = z.object({ kind: Key, label: Label.optional(), outcome: OutcomeSchema.optional(), retain: RetainSchema.optional(), ...OccurrenceMeaningShape }).strict()

export type MeaningRole = typeof MEANING_ROLES[number]
export type Closeness = typeof CLOSENESS[number]
export type Disclosure = typeof DISCLOSURES[number]
export type Coordinate = typeof COORDINATES[number]
export type Health = z.infer<typeof HealthSchema>
export type Outcome = z.infer<typeof OutcomeSchema>
export type FieldDescriptor = z.infer<typeof FieldDescriptorSchema>
export type FieldRef = z.infer<typeof FieldRefSchema>
export type NodeKind = z.infer<typeof NodeKindSchema>
export type LinkKind = z.infer<typeof LinkKindSchema>
export type ActivityKind = z.infer<typeof ActivityKindSchema>
export type Retain = z.infer<typeof RetainSchema>
export type Salience = typeof SALIENCES[number]
export type Direction = typeof DIRECTIONS[number]
export type SalienceRule = z.infer<typeof SalienceSchema>
export type KindMagnitude = z.infer<typeof KindMagnitudeSchema>

export const HEALTH_SEVERITY: Record<Health, number> = { critical: 4, warning: 3, unknown: 2, ok: 1, inactive: 0 }

export const fieldKey = (ref: FieldRef): string => typeof ref === 'string' ? ref : ref.key

export const fieldKeys = (refs: ReadonlyArray<FieldRef> | undefined): string[] | undefined => refs?.map(fieldKey)

export const describeField = (ref: FieldRef): FieldDescriptor => typeof ref === 'string' ? { key: ref } : ref

const MEANINGS = new Set<string>(MEANING_ROLES)

const SHOWN = new Set<string>(DISCLOSURES)

export const meaningOf = (field: { role?: string }): MeaningRole | undefined => field.role && MEANINGS.has(field.role) ? field.role as MeaningRole : undefined

export const disclosureOf = (field: { role?: string, show?: Disclosure }): Disclosure | undefined =>
  field.show ?? (field.role && SHOWN.has(field.role) ? field.role as Disclosure : undefined)

export const healthField = (refs: ReadonlyArray<FieldRef> | undefined): FieldDescriptor | undefined =>
  refs?.map(describeField).find((field) => field.role === 'health')

const SCALE = new Set<string>(HealthSchema.options)

/**
 * healthOf
 *
 * @description An entity's health from its health field: undefined when no field is declared, unknown when the
 *              value is missing or unmapped, the mapped value, or the value itself when it is already on the scale.
 */

export const healthOf = (entity: { attrs?: Record<string, unknown> }, field: FieldDescriptor | undefined): Health | undefined => {
  if (!field) { return undefined }
  const value = entity.attrs?.[field.key]
  if (value === undefined || value === null) { return 'unknown' }
  const mapped = field.health?.[String(value)]
  if (mapped) { return mapped }
  return SCALE.has(String(value)) ? String(value) as Health : 'unknown'
}
