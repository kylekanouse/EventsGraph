import { z } from './zod'
import { LocalUrlSchema } from './encoding'

const Key = z.string().min(1).max(100)

const Label = z.string().min(1).max(200)

// One scale for every source, so the viewer can draw health the same way whatever sent it.
export const HealthSchema = z.enum(['ok', 'warning', 'critical', 'unknown', 'inactive'])

export const OutcomeSchema = z.enum(['ok', 'warning', 'error'])

// group: entities sharing the value belong together. position: the value places the entity in a space.
export const ROLES = ['health', 'primary', 'secondary', 'group', 'detail', 'position', 'identifier', 'hidden'] as const

export const FieldShape = {
  key: Key,
  label: z.string().max(100).optional(),
  type: z.enum(['string', 'number', 'boolean', 'time']).optional(),
  unit: z.string().max(20).optional(),
  format: z.enum(['number', 'percent', 'duration', 'bytes', 'time']).optional(),
  role: z.enum(ROLES).optional(),
  // Maps the field's values to the health scale.
  health: z.record(z.string().max(200), HealthSchema).optional(),
}

export const healthNeedsRole = (field: { health?: unknown, role?: string }): boolean => field.health === undefined || field.role === 'health'

export const FieldDescriptorSchema = z.object(FieldShape).strict().refine(healthNeedsRole, { message: 'a health map needs role "health"' })

// A field is named by its key alone, or described.
export const FieldRefSchema = z.union([Key, FieldDescriptorSchema])

// `hidden` kinds start hidden; the viewer can show them.
export const NodeKindSchema = z.object({ kind: Key, label: Label.optional(), plural: Label.optional(), icon: LocalUrlSchema.optional(), hidden: z.boolean().optional() }).strict()

// `label` reads from the source ("calls"), `inverseLabel` from the target ("called by").
export const LinkKindSchema = z.object({ kind: Key, label: Label.optional(), inverseLabel: Label.optional() }).strict()

// How many of an occurrence a stream keeps, and for how long: the newest `count`, none older than `ageSec`.
export const RetainSchema = z.object({ count: z.number().int().positive().max(100000).optional(), ageSec: z.number().positive().max(30 * 86400).optional() }).strict()

export const ActivityKindSchema = z.object({ kind: Key, label: Label.optional(), outcome: OutcomeSchema.optional(), retain: RetainSchema.optional() }).strict()

export type Health = z.infer<typeof HealthSchema>
export type Outcome = z.infer<typeof OutcomeSchema>
export type FieldDescriptor = z.infer<typeof FieldDescriptorSchema>
export type FieldRef = z.infer<typeof FieldRefSchema>
export type NodeKind = z.infer<typeof NodeKindSchema>
export type LinkKind = z.infer<typeof LinkKindSchema>
export type ActivityKind = z.infer<typeof ActivityKindSchema>
export type Retain = z.infer<typeof RetainSchema>

export const HEALTH_SEVERITY: Record<Health, number> = { critical: 4, warning: 3, unknown: 2, ok: 1, inactive: 0 }

export const fieldKey = (ref: FieldRef): string => typeof ref === 'string' ? ref : ref.key

export const fieldKeys = (refs: ReadonlyArray<FieldRef> | undefined): string[] | undefined => refs?.map(fieldKey)

export const describeField = (ref: FieldRef): FieldDescriptor => typeof ref === 'string' ? { key: ref } : ref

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
