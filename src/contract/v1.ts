import { z } from 'zod'

// v1 is what the in-process oracles send today. It is described as it is, not as it should be: fields may be null,
// and nodes and events carry extra keys, so these schemas accept unknown keys. v2 does not.

const optionalText = z.string().nullable().optional()

const Id = z.union([z.string(), z.number()])

export const GraphNodeV1Schema = z.object({
  id: Id,
  group: z.union([z.number(), z.string()]).nullable().optional(),
  label: optionalText,
  val: z.number().nullable().optional(),
  desc: optionalText,
  icon: optionalText,
  type: optionalText,
  url: optionalText,
  color: optionalText,
  image: optionalText,
}).passthrough()

const Endpoint = z.union([Id, z.object({ id: Id }).passthrough()])

export const GraphLinkV1Schema = z.object({
  source: Endpoint,
  target: Endpoint,
  label: optionalText,
  val: z.number().nullable().optional(),
  type: optionalText,
}).passthrough()

export const GraphDataV1Schema = z.object({
  nodes: z.array(GraphNodeV1Schema),
  links: z.array(GraphLinkV1Schema),
})

export const EventDataV1Schema = z.object({
  action: z.string(),
  source: Endpoint,
  target: Endpoint,
  id: z.string().optional(),
  category: z.string().optional(),
  label: z.string().optional(),
  val: z.number().optional(),
  value: z.number().optional(),
  type: z.string().optional(),
  timestamp: z.number().optional(),
}).passthrough()

export const ResponseMetaV1Schema = z.object({
  status: z.enum(['pending', 'error', 'completed']).optional(),
  progress: z.number().optional(),
  timeSent: z.string(),
})

// buildResponse sends an empty string where a response has no graph or event.
export const ContextResponseV1Schema = z.object({
  contractVersion: z.literal('1').optional(),
  id: z.string(),
  collection: z.string(),
  context: z.string(),
  rootNodeID: z.string().optional(),
  graphData: z.union([GraphDataV1Schema, z.literal('')]).optional(),
  eventData: z.union([EventDataV1Schema, z.literal('')]).optional(),
  meta: ResponseMetaV1Schema,
  feed: z.string().optional(),
  seq: z.number().int().nonnegative().optional(),
})

export const ContextRequestSchema = z.object({
  collection: z.string().min(1).max(100),
  context: z.string().min(1).max(100),
  isStream: z.boolean().optional().default(false),
  params: z.record(z.unknown()).optional().default({}),
  contractVersion: z.enum(['1', '2']).optional(),
  // Echoed in feedOpened, so a viewer can tell which of its requests a feed answers.
  requestId: z.string().max(100).optional(),
})

export type GraphNodeV1 = z.infer<typeof GraphNodeV1Schema>
export type GraphLinkV1 = z.infer<typeof GraphLinkV1Schema>
export type GraphDataV1 = z.infer<typeof GraphDataV1Schema>
export type EventDataV1 = z.infer<typeof EventDataV1Schema>
export type ResponseMetaV1 = z.infer<typeof ResponseMetaV1Schema>
export type ContextResponseV1 = z.infer<typeof ContextResponseV1Schema>
// Oracles read their own params freely, so params stays untyped here.
export type ContextRequest = Omit<z.infer<typeof ContextRequestSchema>, 'params'> & { params: any }
