import { z } from './zod'
import { OutcomeSchema } from './semantics'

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

// What the server says to viewers. Manifests from sources may say any of SOURCE_VERSIONS.
export const CONTRACT_VERSION = '9' as const

export const SOURCE_VERSIONS = ['2', '3', '4', '5', '6', '7', '8', '9'] as const

export const MAX_LINK_KINDS: number = 32

// At most this many recent activities ride on a snapshot, for the viewer's event log.
export const MAX_BACKLOG: number = 500

export const createSchemas = (limits: ContractLimits = DEFAULT_LIMITS) => {

  const Id = z.string().min(1).max(limits.maxIdLength)
  const Text = z.string().max(limits.maxTextLength)
  const Attrs = z.record(z.string().max(limits.maxIdLength), z.union([Text, z.number(), z.boolean()]))
    .refine((attrs) => Object.keys(attrs).length <= limits.maxAttrs, { message: `at most ${limits.maxAttrs} attrs` })

  // Who reports the node: written by curation (a World's projection, browser composition), in place of a source.
  const Provenance = z.object({
    sources: z.array(Id).max(64),
    // Fewer sources report the node than report its type.
    partial: z.boolean().optional(),
    // Properties the sources disagree on beyond the type's tolerance.
    disputed: z.array(Id).max(limits.maxAttrs).optional(),
    // Named by a relation but reported by no source.
    stub: z.boolean().optional(),
  }).strict()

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
    provenance: Provenance.optional(),
  }).strict()

  // One link per ordered pair; when several relation types join the pair, `kinds` lists them all and `kind` is the first.
  const Link = z.object({
    source: Id,
    target: Id,
    label: Text.optional(),
    kind: Id.optional(),
    kinds: z.array(Id).min(2).max(MAX_LINK_KINDS).optional(),
    val: z.number().finite().optional(),
    attrs: Attrs.optional(),
  }).strict().refine(
    (link) => link.kinds === undefined || (link.kind === link.kinds[0] && new Set(link.kinds).size === link.kinds.length),
    { message: 'a link\'s kinds are distinct and start with its kind' },
  )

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
    // Overrides the outcome the activity's kind declares, for this one activity.
    outcome: OutcomeSchema.optional(),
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

  // merged: `from` became an alias of `into` and is removed by the same delta. split: `into` was cut out of `from`,
  // which lives on. Ids are the entities' node ids.
  const IdentityEvent = z.object({ type: z.enum(['merged', 'split']), from: Id, into: Id }).strict()

  // Payloads are what sources send; a message is a payload with the envelope only the session assigns.
  // `at` is the source's time the graph was true, or the change happened.
  const SourceTime = z.string().datetime({ offset: true })

  const shapes = {
    snapshot: {
      type: z.literal('snapshot'),
      graph: z.object({
        nodes: z.array(Node).max(limits.maxNodesPerMessage),
        links: z.array(Link).max(limits.maxLinksPerMessage),
      }).strict(),
      rootNodeId: Id.optional(),
      at: SourceTime.optional(),
      // Recent activities for the event log; drawn as history only, never animated.
      activities: z.array(Activity).max(MAX_BACKLOG).optional(),
    },
    delta: { type: z.literal('delta'), delta: Delta, identity: z.array(IdentityEvent).max(limits.maxNodesPerMessage).optional(), at: SourceTime.optional() },
    activity: { type: z.literal('activity'), activity: Activity },
    progress: { type: z.literal('progress'), progress: z.number().min(0).max(1) },
    complete: { type: z.literal('complete') },
    error: { type: z.literal('error'), code: Id, message: Text },
  }

  const Envelope = { contractVersion: z.literal(CONTRACT_VERSION), feed: Id, seq: z.number().int().nonnegative() }

  // A remote source's protocol carries whole messages in the version its manifest declares.
  const SourceEnvelope = { ...Envelope, contractVersion: z.enum(SOURCE_VERSIONS) }

  const Payload = z.discriminatedUnion('type', [
    z.object(shapes.snapshot).strict(),
    z.object(shapes.delta).strict(),
    z.object(shapes.activity).strict(),
    z.object(shapes.progress).strict(),
    z.object(shapes.complete).strict(),
    z.object(shapes.error).strict(),
  ])

  const Message = z.discriminatedUnion('type', [
    z.object({ ...Envelope, ...shapes.snapshot }).strict(),
    z.object({ ...Envelope, ...shapes.delta }).strict(),
    z.object({ ...Envelope, ...shapes.activity }).strict(),
    z.object({ ...Envelope, ...shapes.progress }).strict(),
    z.object({ ...Envelope, ...shapes.complete }).strict(),
    z.object({ ...Envelope, ...shapes.error }).strict(),
  ])

  const SourceMessage = z.discriminatedUnion('type', [
    z.object({ ...SourceEnvelope, ...shapes.snapshot }).strict(),
    z.object({ ...SourceEnvelope, ...shapes.delta }).strict(),
    z.object({ ...SourceEnvelope, ...shapes.activity }).strict(),
    z.object({ ...SourceEnvelope, ...shapes.progress }).strict(),
    z.object({ ...SourceEnvelope, ...shapes.complete }).strict(),
    z.object({ ...SourceEnvelope, ...shapes.error }).strict(),
  ])

  return { Provenance, Node, Link, LinkRef, Activity, Delta, IdentityEvent, Payload, Message, SourceMessage }
}

const schemas = createSchemas()

export const NodeProvenanceSchema = schemas.Provenance
export const NodeSchema = schemas.Node
export const LinkSchema = schemas.Link
export const ActivitySchema = schemas.Activity
export const DeltaSchema = schemas.Delta
export const IdentityEventSchema = schemas.IdentityEvent
export const PayloadSchema = schemas.Payload
export const MessageSchema = schemas.Message
export const SourceMessageSchema = schemas.SourceMessage

export type Node = z.infer<typeof NodeSchema>
export type NodeProvenance = z.infer<typeof NodeProvenanceSchema>
export type Link = z.infer<typeof LinkSchema>

export const kindsOf = (link: { kind?: string, kinds?: ReadonlyArray<string> }): string[] => link.kinds ? [...link.kinds] : link.kind !== undefined ? [link.kind] : []
export type Activity = z.infer<typeof ActivitySchema>
export type Delta = z.infer<typeof DeltaSchema>
export type IdentityEvent = z.infer<typeof IdentityEventSchema>
export type Payload = z.infer<typeof PayloadSchema>
export type Message = z.infer<typeof MessageSchema>
export type SnapshotMessage = Extract<Message, { type: 'snapshot' }>
export type DeltaMessage = Extract<Message, { type: 'delta' }>
export type ActivityMessage = Extract<Message, { type: 'activity' }>
export type SnapshotPayload = Extract<Payload, { type: 'snapshot' }>
