import { z } from './zod'

const Key = z.string().min(1).max(100)

const Scalar = z.union([z.string().max(200), z.number().finite(), z.boolean()])

export const MAX_FEATURED: number = 20

// A context the deployment highlights in the request menu, with the params it opens with. Viewer protocol, not part
// of any manifest: an older server answers its route with 404, and the viewer then shows no featured group.
export const FeaturedEntrySchema = z.object({
  oracle: Key,
  context: Key,
  label: z.string().min(1).max(200).optional(),
  params: z.record(Key, Scalar).optional(),
}).strict()

export const FeaturedListSchema = z.object({ featured: z.array(FeaturedEntrySchema).max(MAX_FEATURED) }).strict()

export type FeaturedEntry = z.infer<typeof FeaturedEntrySchema>
export type FeaturedList = z.infer<typeof FeaturedListSchema>
