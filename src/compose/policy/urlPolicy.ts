import { Node, Payload } from '../../contract'

const HTTP = /^https?:\/\//i

export const isHttpUrl = (url: string): boolean => HTTP.test(url)

const strip = (node: Node, count: { stripped: number }): Node => {
  if (node.url === undefined || isHttpUrl(node.url)) { return node }
  count.stripped++
  const rest = { ...node }
  delete rest.url
  return rest
}

/**
 * applyUrlPolicy
 *
 * @description Removes a node url that is not http(s), so a source cannot hand the browser a javascript: or data:
 *              link. The node itself is kept, so one bad link does not end a feed.
 */

export const applyUrlPolicy = <T extends Payload>(message: T): { payload: T, stripped: number } => {
  const payload: Payload = message
  const count = { stripped: 0 }
  switch (payload.type) {
    case 'snapshot': {
      const nodes = payload.graph.nodes.map((node) => strip(node, count))
      return { payload: (count.stripped ? { ...payload, graph: { ...payload.graph, nodes } } : message) as T, stripped: count.stripped }
    }
    case 'delta': {
      const upsertNodes = payload.delta.upsertNodes?.map((node) => strip(node, count))
      return { payload: (count.stripped ? { ...payload, delta: { ...payload.delta, upsertNodes } } : message) as T, stripped: count.stripped }
    }
    default:
      return { payload: message, stripped: 0 }
  }
}
