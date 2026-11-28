import { ActivityV2, LinkV2, Message, NodeV2 } from '../../contract'

export interface FieldPolicy {
  node?: string[]
  link?: string[]
  activity?: string[]
}

type Attrs = NodeV2['attrs']

const pick = (attrs: Attrs, allowed: string[] | undefined): Attrs => {
  if (!attrs || !allowed?.length) { return undefined }
  const out = Object.fromEntries(Object.entries(attrs).filter(([key]) => allowed.includes(key)))
  return Object.keys(out).length ? out : undefined
}

const withAttrs = <T extends { attrs?: Attrs }>(entity: T, allowed: string[] | undefined): T => {
  const { attrs, ...rest } = entity
  const kept = pick(attrs, allowed)
  return (kept ? { ...rest, attrs: kept } : rest) as T
}

// Drops every attrs key the policy does not name, so only what the operator allowed reaches a browser.
export const applyFieldPolicy = (message: Message, policy: FieldPolicy): Message => {
  switch (message.type) {
    case 'snapshot':
      return {
        ...message,
        graph: {
          nodes: message.graph.nodes.map((node) => withAttrs<NodeV2>(node, policy.node)),
          links: message.graph.links.map((link) => withAttrs<LinkV2>(link, policy.link)),
        },
      }
    case 'delta':
      return {
        ...message,
        delta: {
          ...message.delta,
          upsertNodes: message.delta.upsertNodes?.map((node) => withAttrs<NodeV2>(node, policy.node)),
          upsertLinks: message.delta.upsertLinks?.map((link) => withAttrs<LinkV2>(link, policy.link)),
        },
      }
    case 'activity':
      return { ...message, activity: withAttrs<ActivityV2>(message.activity, policy.activity) }
    default:
      return message
  }
}
