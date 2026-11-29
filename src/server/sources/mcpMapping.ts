import { ParamPropertySchema, ParamsSchema } from '../../contract'

const PARAM_KEYS = ['type', 'title', 'description', 'enum', 'items', 'default', 'minimum', 'maximum', 'maxLength'] as const

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

/**
 * A tool's input schema as the params subset a manifest uses. Keywords outside the subset are ignored; a property
 * the subset cannot express is left out, unless it is required, in which case the tool cannot be offered.
 */
export const paramsFromInputSchema = (input: unknown): { ok: true, schema: ParamsSchema, dropped: string[] } | { ok: false, reason: string } => {

  if (!isObject(input) || (input.type !== undefined && input.type !== 'object')) { return { ok: false, reason: 'input schema is not an object schema' } }

  const required = Array.isArray(input.required) ? input.required.filter((name): name is string => typeof name === 'string') : []
  const properties: ParamsSchema['properties'] = {}
  const dropped: string[] = []

  for (const [name, raw] of Object.entries(isObject(input.properties) ? input.properties : {})) {
    const subset = isObject(raw) ? Object.fromEntries(PARAM_KEYS.filter((key) => raw[key] !== undefined).map((key) => [key, raw[key]])) : {}
    if (isObject(subset.items)) {
      const items = subset.items
      subset.items = items.enum === undefined ? { type: items.type } : { type: items.type, enum: items.enum }
    }
    const checked = ParamPropertySchema.safeParse(subset)
    if (checked.success && name.length <= 100) {
      properties[name] = checked.data
    } else if (required.includes(name)) {
      return { ok: false, reason: `required parameter ${name} cannot be expressed as a form field` }
    } else {
      dropped.push(name)
    }
  }

  const kept = required.filter((name) => properties[name] !== undefined)
  return { ok: true, schema: kept.length ? { type: 'object', properties, required: kept } : { type: 'object', properties }, dropped }
}
