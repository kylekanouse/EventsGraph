import { z } from 'zod'

export const ContextRequestSchema = z.object({
  collection: z.string().min(1).max(100),
  context: z.string().min(1).max(100),
  isStream: z.boolean().optional().default(false),
  params: z.record(z.unknown()).optional().default({}),
  // Echoed in feedOpened, so a viewer can tell which of its requests a feed answers.
  requestId: z.string().max(100).optional(),
})

// Oracles read their own params freely, so params stays untyped here.
export type ContextRequest = Omit<z.infer<typeof ContextRequestSchema>, 'params'> & { params: any }
