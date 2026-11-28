import { ContextResponseV1, EventDataV1, GraphDataV1, GraphLinkV1, GraphNodeV1 } from './v1'
import { ActivityV2, CONTRACT_VERSION, LinkV2, Message, NodeV2 } from './v2'

type Endpoint = GraphLinkV1['source']

const text = (value: unknown): string | undefined =>
  (value === undefined || value === null || value === '') ? undefined : String(value)

const finite = (value: unknown): number | undefined =>
  (typeof value === 'number' && Number.isFinite(value)) ? value : undefined

const endpointId = (endpoint: Endpoint | undefined): string | undefined =>
  (endpoint === undefined || endpoint === null) ? undefined : text(typeof endpoint === 'object' ? endpoint.id : endpoint)

const compact = <T extends object>(object: T): T => {
  Object.keys(object).forEach((key) => { if ((object as any)[key] === undefined) { delete (object as any)[key] } })
  return object
}

// Keys v2 does not define (for example a v1 node's `request` or `image`) are dropped, so only contract fields reach the renderer.
export const nodeFromV1 = (node: GraphNodeV1): NodeV2 => compact({
  id: String(node.id),
  label: text(node.label),
  kind: text(node.type),
  group: (typeof node.group === 'number') ? node.group : text(node.group),
  val: finite(node.val),
  color: text(node.color),
  icon: text(node.icon),
  desc: text(node.desc),
  url: text(node.url),
})

export const linkFromV1 = (link: GraphLinkV1): LinkV2 | undefined => {
  const source = endpointId(link.source), target = endpointId(link.target)
  if (source === undefined || target === undefined) { return undefined }
  return compact({ source, target, label: text(link.label), kind: text(link.type), val: finite(link.val) })
}

export const graphFromV1 = (graph: GraphDataV1): { nodes: NodeV2[], links: LinkV2[] } => ({
  nodes: graph.nodes.filter((node) => node && node.id !== undefined && node.id !== null).map(nodeFromV1),
  links: graph.links.map(linkFromV1).filter((link): link is LinkV2 => link !== undefined),
})

// v1 events carry no id or instant of their own, so both are derived.
export const activityFromV1 = (event: EventDataV1, now: number = Date.now()): ActivityV2 | undefined => {
  const source = endpointId(event.source), target = endpointId(event.target)
  if (source === undefined || target === undefined) { return undefined }
  const at = finite(event.timestamp) ?? now
  return compact({
    id: text(event.id) ?? `v1:${at}:${source}→${target}`,
    at: new Date(at).toISOString(),
    kind: text(event.type) ?? text(event.category) ?? text(event.action) ?? 'event',
    source,
    target,
    magnitude: finite(event.val) ?? finite(event.value),
    label: text(event.label),
  })
}

export interface V1ConversionOptions {
  feed: string
  seq: number
  // A stream's later graphs add to the scene, so they become deltas; a one-shot response is a snapshot.
  graphAs: 'snapshot' | 'delta'
  now?: number
}

// One v1 response becomes up to two v2 messages: its graph, then its event. Seqs are assigned from options.seq on.
export const messagesFromV1 = (response: ContextResponseV1, options: V1ConversionOptions): Message[] => {

  const messages: Message[] = []
  const envelope = (offset: number) => ({ contractVersion: CONTRACT_VERSION, feed: options.feed, seq: options.seq + offset })

  if (response.graphData) {
    const graph = graphFromV1(response.graphData)
    if (options.graphAs === 'snapshot') {
      messages.push(compact({ ...envelope(messages.length), type: 'snapshot' as const, graph, rootNodeId: text(response.rootNodeID) }))
    } else {
      messages.push({ ...envelope(messages.length), type: 'delta', delta: { upsertNodes: graph.nodes, upsertLinks: graph.links } })
    }
  }

  if (response.eventData) {
    const activity = activityFromV1(response.eventData, options.now)
    if (activity) { messages.push({ ...envelope(messages.length), type: 'activity', activity }) }
  }

  return messages
}
