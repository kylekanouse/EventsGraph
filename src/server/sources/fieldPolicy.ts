import { Activity, Link, ManifestContext, Node, Payload, fieldKeys } from '../../contract'

export interface FieldPolicy {
  node?: string[]
  link?: string[]
  activity?: string[]
}

// A context's declared fields as a policy: the keys of each list, whether named or described.
export const declaredPolicy = (fields: ManifestContext['fields']): FieldPolicy | undefined => fields && {
  node: fieldKeys(fields.node),
  link: fieldKeys(fields.link),
  activity: fieldKeys(fields.activity),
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
export const applyFieldPolicy = <T extends Payload>(message: T, policy: FieldPolicy): T => {
  const payload: Payload = message
  switch (payload.type) {
    case 'snapshot':
      return {
        ...payload,
        graph: {
          nodes: payload.graph.nodes.map((node) => withAttrs<Node>(node, policy.node)),
          links: payload.graph.links.map((link) => withAttrs<Link>(link, policy.link)),
        },
        ...(payload.activities ? { activities: payload.activities.map((activity) => withAttrs<Activity>(activity, policy.activity)) } : {}),
      } as T
    case 'delta':
      return {
        ...payload,
        delta: {
          ...payload.delta,
          upsertNodes: payload.delta.upsertNodes?.map((node) => withAttrs<Node>(node, policy.node)),
          upsertLinks: payload.delta.upsertLinks?.map((link) => withAttrs<Link>(link, policy.link)),
        },
      } as T
    case 'activity':
      return { ...payload, activity: withAttrs<Activity>(payload.activity, policy.activity) } as T
    default:
      return message
  }
}
