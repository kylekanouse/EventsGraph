import { z } from './zod'

// Whether a context streams is the manifest's business, and the server's answer to the open names the feed.
export const OpenFeedRequestSchema = z.object({
  oracle: z.string().min(1).max(100),
  context: z.string().min(1).max(100),
  params: z.record(z.string(), z.unknown()).optional().default({}),
}).strict()

export type OpenFeedRequest = z.infer<typeof OpenFeedRequestSchema>

export type OpenFeedAnswer = { ok: true, feed: string } | { ok: false, reason: string }
