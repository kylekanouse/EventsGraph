import { z } from './zod'
import { SOURCE_VERSIONS } from './schemas'
import { ViewSpecSchema } from './view'
import { EncodingProfileSchema } from './encoding'
import { EMPTY_PARAMS_SCHEMA, ParamsSchemaSchema } from './params'
import { LegacyActionSchema } from './actions'
import { ActivityKindSchema, FieldRef, FieldRefSchema, LinkKindSchema, NodeKindSchema, describeField } from './semantics'
import { IntentSchema, pairProblems } from './ontology'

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

const contextShape = {
  id: Id,
  label: z.string().max(200),
  streamable: z.boolean(),
  params: ParamsSchemaSchema.default(EMPTY_PARAMS_SCHEMA),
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
  // What a viewer or agent may ask of the context's entities, or of the scene, beyond looking at them.
  intents: z.array(IntentSchema).max(50).optional(),
  // Ways to see the context; the first opens by default.
  views: z.array(ViewSpecSchema).max(20).optional(),
}

type ContextShape = { fields?: Partial<Record<typeof ENTITIES[number], FieldRef[]>>, kinds?: { activity?: Array<{ kind: string, direction?: string, pairs?: string }> } & Partial<Record<typeof ENTITIES[number], Array<{ kind: string }>>>, intents?: Array<{ intent: string }>, actions?: Array<{ id: string }>, views?: Array<{ id: string }> }

const checkContext = (context: ContextShape, ctx: z.RefinementCtx): void => {
  checkFields(context.fields, ctx)
  checkKinds(context.kinds, ctx)
  pairProblems((context.kinds?.activity ?? []).map((kind) => ({ ...kind, type: kind.kind })))
    .forEach(({ index, message }) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['kinds', 'activity', index, 'pairs'], message }))
  const ids = new Set<string>()
  ;[...(context.intents ?? []).map(({ intent }) => ['intents', intent] as const), ...(context.actions ?? []).map(({ id }) => ['actions', id] as const)].forEach(([list, id], i) => {
    if (ids.has(id)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: [list, i], message: `intent ${id} appears twice` }) }
    ids.add(id)
  })
  const views = new Set<string>()
  ;(context.views || []).forEach(({ id }, i) => {
    if (views.has(id)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['views', i], message: `view ${id} appears twice` }) }
    views.add(id)
  })
}

export const ManifestContextSchema = z.object(contextShape).strict().superRefine(checkContext)

// What a source may send: before version 7 a context could carry an encoding profile, which the server translates
// and drops at the port (src/server/sources/legacy.ts).
// Before version 8 it declared actions, which the port translates to intents.
export const SourceContextSchema = z.object({ ...contextShape, encoding: EncodingProfileSchema.optional(), actions: z.array(LegacyActionSchema).max(50).optional() }).strict().superRefine(checkContext)

const Oracle = z.object({ id: Id, label: z.string().max(200), description: z.string().max(2000).optional() }).strict()

// What Events Graph serves and builds: no presentation, whatever version the source spoke.
export const ManifestSchema = z.object({
  contractVersion: z.enum(SOURCE_VERSIONS),
  oracle: Oracle,
  contexts: z.array(ManifestContextSchema),
}).strict()

// The first contract version without encoding profiles, and the last with one.
export const PROFILE_RETIRED: number = 7

export const LAST_PROFILE_VERSION = '6' as const

// The first contract version whose contexts declare intents in place of actions.
export const ACTIONS_RETIRED: number = 8

export const LAST_ACTIONS_VERSION = '7' as const

// A v2 manifest is a valid v3 or v4 manifest: every later key is optional. From version 7 a profile is refused.
export const SourceManifestSchema = z.object({
  contractVersion: z.enum(SOURCE_VERSIONS),
  oracle: Oracle,
  contexts: z.array(SourceContextSchema),
}).strict().superRefine((manifest, ctx) => {
  const version = Number(manifest.contractVersion)
  manifest.contexts.forEach((context, i) => {
    if (context.encoding && version >= PROFILE_RETIRED) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['contexts', i, 'encoding'], message: `contract ${manifest.contractVersion} has no encoding profile: expression comes from meaning` }) }
    if (context.actions && version >= ACTIONS_RETIRED) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['contexts', i, 'actions'], message: `contract ${manifest.contractVersion} declares intents, not actions` }) }
    if (context.intents && version < ACTIONS_RETIRED) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['contexts', i, 'intents'], message: `contract ${manifest.contractVersion} declares actions; intents arrive in contract ${ACTIONS_RETIRED}` }) }
  })
})

export type ManifestContext = z.infer<typeof ManifestContextSchema>
export type Manifest = z.infer<typeof ManifestSchema>
export type SourceContext = z.infer<typeof SourceContextSchema>
export type SourceManifest = z.infer<typeof SourceManifestSchema>
