import { z } from 'zod'

export interface ContractLimits {
  maxNodesPerMessage: number
  maxLinksPerMessage: number
  maxIdLength: number
  maxTextLength: number
  maxAttrs: number
}

export const DEFAULT_LIMITS: ContractLimits = {
  maxNodesPerMessage: 50000,
  maxLinksPerMessage: 100000,
  maxIdLength: 256,
  maxTextLength: 2000,
  maxAttrs: 32,
}

export const CONTRACT_VERSION = '2' as const

export const createV2Schemas = (limits: ContractLimits = DEFAULT_LIMITS) => {

  const Id = z.string().min(1).max(limits.maxIdLength)
  const Text = z.string().max(limits.maxTextLength)
  const Attrs = z.record(z.string().max(limits.maxIdLength), z.union([Text, z.number(), z.boolean()]))
    .refine((attrs) => Object.keys(attrs).length <= limits.maxAttrs, { message: `at most ${limits.maxAttrs} attrs` })

  const Node = z.object({
    id: Id,
    label: Text.optional(),
    kind: Id.optional(),
    group: z.union([Id, z.number()]).optional(),
    val: z.number().finite().optional(),
    color: Id.optional(),
    icon: Text.optional(),
    desc: Text.optional(),
    url: Text.optional(),
    attrs: Attrs.optional(),
  }).strict()

  const Link = z.object({
    id: Id.optional(),
    source: Id,
    target: Id,
    label: Text.optional(),
    kind: Id.optional(),
    val: z.number().finite().optional(),
    attrs: Attrs.optional(),
  }).strict()

  const LinkRef = z.object({ source: Id, target: Id }).strict()

  const Activity = z.object({
    id: Id,
    at: z.string().datetime({ offset: true }),
    kind: Id,
    source: Id.optional(),
    target: Id.optional(),
    node: Id.optional(),
    magnitude: z.number().finite().optional(),
    durationMs: z.number().positive().max(60000).optional(),
    label: Text.optional(),
    attrs: Attrs.optional(),
  }).strict().refine(
    (a) => (a.node !== undefined && a.source === undefined && a.target === undefined)
      || (a.node === undefined && a.source !== undefined && a.target !== undefined),
    { message: 'an activity names either a source and a target, or a node' },
  )

  const Delta = z.object({
    upsertNodes: z.array(Node).max(limits.maxNodesPerMessage).optional(),
    removeNodes: z.array(Id).max(limits.maxNodesPerMessage).optional(),
    upsertLinks: z.array(Link).max(limits.maxLinksPerMessage).optional(),
    removeLinks: z.array(LinkRef).max(limits.maxLinksPerMessage).optional(),
  }).strict()

  const Envelope = { contractVersion: z.literal(CONTRACT_VERSION), feed: Id, seq: z.number().int().nonnegative() }

  const Message = z.discriminatedUnion('type', [
    z.object({
      ...Envelope,
      type: z.literal('snapshot'),
      graph: z.object({
        nodes: z.array(Node).max(limits.maxNodesPerMessage),
        links: z.array(Link).max(limits.maxLinksPerMessage),
      }).strict(),
      rootNodeId: Id.optional(),
    }).strict(),
    z.object({ ...Envelope, type: z.literal('delta'), delta: Delta }).strict(),
    z.object({ ...Envelope, type: z.literal('activity'), activity: Activity }).strict(),
    z.object({ ...Envelope, type: z.literal('progress'), progress: z.number().min(0).max(1) }).strict(),
    z.object({ ...Envelope, type: z.literal('complete') }).strict(),
    z.object({ ...Envelope, type: z.literal('error'), code: Id, message: Text }).strict(),
  ])

  return { Node, Link, LinkRef, Activity, Delta, Message }
}

const schemas = createV2Schemas()

export const NodeSchema = schemas.Node
export const LinkSchema = schemas.Link
export const ActivitySchema = schemas.Activity
export const DeltaSchema = schemas.Delta
export const MessageSchema = schemas.Message

export type NodeV2 = z.infer<typeof NodeSchema>
export type LinkV2 = z.infer<typeof LinkSchema>
export type ActivityV2 = z.infer<typeof ActivitySchema>
export type DeltaV2 = z.infer<typeof DeltaSchema>
export type Message = z.infer<typeof MessageSchema>
export type SnapshotMessage = Extract<Message, { type: 'snapshot' }>
export type DeltaMessage = Extract<Message, { type: 'delta' }>
export type ActivityMessage = Extract<Message, { type: 'activity' }>
