import { Activity, Link, Message, Node } from '../../contract'

export interface FieldPolicy {
  node?: string[]
  link?: string[]
  activity?: string[]
}

type Attrs = Node['attrs']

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
          nodes: message.graph.nodes.map((node) => withAttrs<Node>(node, policy.node)),
          links: message.graph.links.map((link) => withAttrs<Link>(link, policy.link)),
        },
      }
    case 'delta':
      return {
        ...message,
        delta: {
          ...message.delta,
          upsertNodes: message.delta.upsertNodes?.map((node) => withAttrs<Node>(node, policy.node)),
          upsertLinks: message.delta.upsertLinks?.map((link) => withAttrs<Link>(link, policy.link)),
        },
      }
    case 'activity':
      return { ...message, activity: withAttrs<Activity>(message.activity, policy.activity) }
    default:
      return message
  }
}
