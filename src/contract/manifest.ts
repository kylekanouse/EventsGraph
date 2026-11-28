import { z } from 'zod'
import { EncodingProfileSchema } from './encoding'
import { EMPTY_PARAMS_SCHEMA, ParamsSchemaSchema } from './params'
import { CONTRACT_VERSION } from './v2'

const Id = z.string().min(1).max(100)

export const ManifestContextSchema = z.object({
  id: Id,
  label: z.string().max(200),
  streamable: z.boolean(),
  // Tells the client how to request the context. A remote manifest speaks v2, so that is the default.
  contractVersion: z.enum(['1', '2']).default('2'),
  params: ParamsSchemaSchema.default(EMPTY_PARAMS_SCHEMA),
  encoding: EncodingProfileSchema.optional(),
  fields: z.object({
    node: z.array(Id).optional(),
    link: z.array(Id).optional(),
    activity: z.array(Id).optional(),
  }).strict().optional(),
}).strict()

export const ManifestSchema = z.object({
  contractVersion: z.literal(CONTRACT_VERSION),
  oracle: z.object({ id: Id, label: z.string().max(200), description: z.string().max(2000).optional() }).strict(),
  contexts: z.array(ManifestContextSchema),
}).strict()

export type ManifestContext = z.infer<typeof ManifestContextSchema>
export type Manifest = z.infer<typeof ManifestSchema>
