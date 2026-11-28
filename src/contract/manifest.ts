import { z } from 'zod'
import { EncodingProfileSchema } from './encoding'
import { CONTRACT_VERSION } from './v2'

const Id = z.string().min(1).max(100)

export const ManifestContextSchema = z.object({
  id: Id,
  label: z.string().max(200),
  streamable: z.boolean(),
  contractVersion: z.enum(['1', '2']),
  // A small JSON Schema subset that a generated HUD form will read; unchecked until that form exists.
  params: z.record(z.unknown()).default({}),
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
