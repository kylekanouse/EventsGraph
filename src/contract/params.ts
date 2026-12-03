import { z } from './zod'

const Name = z.string().min(1).max(100)

export const ParamPropertySchema = z.object({
  type: z.enum(['string', 'number', 'integer', 'boolean', 'array']),
  title: z.string().max(200).optional(),
  description: z.string().max(1000).optional(),
  enum: z.array(z.union([z.string().max(200), z.number()])).max(100).optional(),
  items: z.object({ type: z.literal('string'), enum: z.array(z.string().max(200)).max(100).optional() }).strict().optional(),
  default: z.unknown().optional(),
  minimum: z.number().optional(),
  maximum: z.number().optional(),
  maxLength: z.number().int().positive().max(10000).optional(),
}).strict()

// The small JSON Schema subset a manifest uses for a context's parameters, enough to generate a form.
export const ParamsSchemaSchema = z.object({
  type: z.literal('object'),
  properties: z.record(Name, ParamPropertySchema).default({}),
  required: z.array(Name).optional(),
}).strict()

export type ParamProperty = z.infer<typeof ParamPropertySchema>
export type ParamsSchema = z.infer<typeof ParamsSchemaSchema>

export const EMPTY_PARAMS_SCHEMA: ParamsSchema = { type: 'object', properties: {} }

export type ParamsCheck = { ok: true, params: Record<string, unknown> } | { ok: false, reason: string, param: string }

const checkValue = (name: string, property: ParamProperty, value: unknown): string | undefined => {

  if (property.type === 'array') {
    if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) { return `${name} must be a list of strings` }
    const allowed = property.items?.enum
    if (allowed && !value.every((item) => allowed.includes(item as string))) { return `${name} has a value outside ${allowed.join(', ')}` }
    return undefined
  }

  if (property.type === 'boolean') { return (typeof value === 'boolean') ? undefined : `${name} must be true or false` }

  if (property.type === 'string') {
    if (typeof value !== 'string') { return `${name} must be text` }
    if (property.maxLength !== undefined && value.length > property.maxLength) { return `${name} is longer than ${property.maxLength}` }
  } else {
    if (typeof value !== 'number' || !Number.isFinite(value)) { return `${name} must be a number` }
    if (property.type === 'integer' && !Number.isInteger(value)) { return `${name} must be a whole number` }
    if (property.minimum !== undefined && value < property.minimum) { return `${name} is below ${property.minimum}` }
    if (property.maximum !== undefined && value > property.maximum) { return `${name} is above ${property.maximum}` }
  }

  if (property.enum && !property.enum.includes(value as string | number)) { return `${name} must be one of ${property.enum.join(', ')}` }

  return undefined
}

// Keeps only the parameters the schema names, fills defaults, and checks types, ranges and required ones.
export const checkParams = (schema: ParamsSchema, params: Record<string, unknown>): ParamsCheck => {

  const out: Record<string, unknown> = {}

  for (const [name, property] of Object.entries(schema.properties)) {
    const value = (params[name] === undefined || params[name] === '') ? property.default : params[name]
    if (value === undefined) {
      if (schema.required?.includes(name)) { return { ok: false, reason: `${name} is required`, param: name } }
      continue
    }
    const problem = checkValue(name, property, value)
    if (problem) { return { ok: false, reason: problem, param: name } }
    out[name] = value
  }

  return { ok: true, params: out }
}
