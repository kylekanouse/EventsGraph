import { z } from 'zod'

const Id = z.string().min(1).max(256)

const MessageType = z.enum(['snapshot', 'delta', 'activity', 'progress', 'complete', 'error'])

export const FeedRejectedSchema = z.object({
  feed: Id,
  type: MessageType,
  reason: z.string().max(2000),
}).strict()

export const FeedEndedSchema = z.object({
  feed: Id,
  status: z.enum(['completed', 'failed', 'closed']),
  reason: z.string().max(2000).optional(),
}).strict()

export type FeedRejected = z.infer<typeof FeedRejectedSchema>
export type FeedEnded = z.infer<typeof FeedEndedSchema>
