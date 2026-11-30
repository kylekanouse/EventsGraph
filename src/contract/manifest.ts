import { z } from './zod'
import { SOURCE_VERSIONS } from './schemas'
import { ViewSpecSchema } from './view'
import { EncodingProfileSchema } from './encoding'
import { EMPTY_PARAMS_SCHEMA, ParamsSchemaSchema } from './params'
import { ActionDescriptorSchema } from './actions'
import { ActivityKindSchema, FieldRef, FieldRefSchema, LinkKindSchema, NodeKindSchema, describeField } from './semantics'

const Id = z.string().min(1).max(100)

const Fields = z.array(FieldRefSchema).max(100)

const ENTITIES = ['node', 'link', 'activity'] as const

// Every key at most once per list, and at most one health field per list.
const checkFields = (fields: Partial<Record<typeof ENTITIES[number], FieldRef[]>> | undefined, ctx: z.RefinementCtx): void => {
  ENTITIES.forEach((entity) => {
    const list = (fields?.[entity] || []).map(describeField)
    const seen = new Set<string>()
    list.forEach((field, i) => {
      if (seen.has(field.key)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fields', entity, i], message: `field ${field.key} appears twice` }) }
      seen.add(field.key)
    })
    if (list.filter((field) => field.role === 'health').length > 1) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['fields', entity], message: 'at most one health field' })
    }
  })
}

const checkKinds = (kinds: Partial<Record<typeof ENTITIES[number], Array<{ kind: string }>>> | undefined, ctx: z.RefinementCtx): void => {
  ENTITIES.forEach((entity) => {
    const seen = new Set<string>()
    ;(kinds?.[entity] || []).forEach(({ kind }, i) => {
      if (seen.has(kind)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['kinds', entity, i], message: `kind ${kind} appears twice` }) }
      seen.add(kind)
    })
  })
}

export const ManifestContextSchema = z.object({
  id: Id,
  label: z.string().max(200),
  streamable: z.boolean(),
  params: ParamsSchemaSchema.default(EMPTY_PARAMS_SCHEMA),
  encoding: EncodingProfileSchema.optional(),
  fields: z.object({
    node: Fields.optional(),
    link: Fields.optional(),
    activity: Fields.optional(),
  }).strict().optional(),
  kinds: z.object({
    node: z.array(NodeKindSchema).max(200).optional(),
    link: z.array(LinkKindSchema).max(200).optional(),
    activity: z.array(ActivityKindSchema).max(200).optional(),
  }).strict().optional(),
  // What a viewer can do with the context's entities beyond looking at them.
  actions: z.array(ActionDescriptorSchema).max(50).optional(),
  // Ways to see the context; the first opens by default.
  views: z.array(ViewSpecSchema).max(20).optional(),
}).strict().superRefine((context, ctx) => {
  checkFields(context.fields, ctx)
  checkKinds(context.kinds, ctx)
  const ids = new Set<string>()
  ;(context.actions || []).forEach(({ id }, i) => {
    if (ids.has(id)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['actions', i], message: `action ${id} appears twice` }) }
    ids.add(id)
  })
  const views = new Set<string>()
  ;(context.views || []).forEach(({ id }, i) => {
    if (views.has(id)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['views', i], message: `view ${id} appears twice` }) }
    views.add(id)
  })
})

// A v2 manifest is a valid v3 or v4 manifest: every later key is optional.
export const ManifestSchema = z.object({
  contractVersion: z.enum(SOURCE_VERSIONS),
  oracle: z.object({ id: Id, label: z.string().max(200), description: z.string().max(2000).optional() }).strict(),
  contexts: z.array(ManifestContextSchema),
}).strict()

export type ManifestContext = z.infer<typeof ManifestContextSchema>
export type Manifest = z.infer<typeof ManifestSchema>
