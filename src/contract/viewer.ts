import { z } from './zod'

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

const Count = z.number().int().nonnegative()

// What happened to a feed's payloads so far: let through by the boundary, applied by the session, outside the
// contract (or with a link removed), dropped over the rate limit, or refused by the session's graph rules.
export const FeedHealthSchema = z.object({
  feed: Id,
  received: Count,
  applied: Count,
  invalid: Count,
  rateLimited: Count,
  rejected: Count,
  lastPayloadAt: z.string().datetime({ offset: true }).optional(),
  sourceAt: z.string().datetime({ offset: true }).optional(),
}).strict()

export type FeedHealth = z.infer<typeof FeedHealthSchema>
