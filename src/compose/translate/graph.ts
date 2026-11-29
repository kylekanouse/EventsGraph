import { search } from 'jmespath'
import { Delta, Link, Node, linkKey } from '../../contract'

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value)

// JMESPath gives null for a field the input lacks; the contract has optional fields, not nullable ones.
export const withoutNulls = (value: unknown): unknown => {
  if (!isObject(value)) { return value }
  return Object.fromEntries(Object.entries(value).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => [k, withoutNulls(v)]))
}

export interface Mapping {
  nodes: string
  links?: string
}

export interface MappedGraph {
  nodes: unknown[]
  links: unknown[]
  rootNodeId?: unknown
}

/**
 * Reads a graph from a tool result or resource. With no mapping the JSON must already be a contract snapshot
 * (without its envelope) or a { nodes, links } graph. The result is not validated here.
 */
export const graphFromJson = (json: unknown, mapping?: Mapping): MappedGraph => {

  if (mapping) {
    const nodes = search(json, mapping.nodes)
    const links = mapping.links ? search(json, mapping.links) : []
    if (!Array.isArray(nodes)) { throw new Error(`mapping ${mapping.nodes} did not give a list of nodes`) }
    if (!Array.isArray(links)) { throw new Error(`mapping ${mapping.links} did not give a list of links`) }
    return { nodes: nodes.map(withoutNulls), links: links.map(withoutNulls) }
  }

  if (isObject(json) && json.type === 'snapshot' && isObject(json.graph)) {
    return { nodes: json.graph.nodes as unknown[], links: (json.graph.links ?? []) as unknown[], rootNodeId: json.rootNodeId }
  }
  if (isObject(json) && Array.isArray(json.nodes)) {
    return { nodes: json.nodes, links: (json.links ?? []) as unknown[] }
  }

  throw new Error('the answer is not a contract snapshot or a { nodes, links } graph, and the context has no mapping')
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)

// The delta that turns one graph into the next; an empty delta means nothing changed.
export const diffGraphs = (previous: { nodes: Node[], links: Link[] }, next: { nodes: Node[], links: Link[] }): Delta => {

  const before = new Map(previous.nodes.map((node) => [node.id, node])),
        after = new Map(next.nodes.map((node) => [node.id, node])),
        linksBefore = new Map(previous.links.map((link) => [linkKey(link.source, link.target), link])),
        linksAfter = new Map(next.links.map((link) => [linkKey(link.source, link.target), link]))

  const delta: Delta = {}

  const removeNodes = [...before.keys()].filter((id) => !after.has(id))
  const upsertNodes = next.nodes.filter((node) => !before.has(node.id) || !same(before.get(node.id), node))
  const removeLinks = previous.links
    .filter((link) => !linksAfter.has(linkKey(link.source, link.target)))
    .map(({ source, target }) => ({ source, target }))
  const upsertLinks = next.links.filter((link) => {
    const key = linkKey(link.source, link.target)
    return !linksBefore.has(key) || !same(linksBefore.get(key), link)
  })

  if (removeNodes.length) { delta.removeNodes = removeNodes }
  if (upsertNodes.length) { delta.upsertNodes = upsertNodes }
  if (removeLinks.length) { delta.removeLinks = removeLinks }
  if (upsertLinks.length) { delta.upsertLinks = upsertLinks }

  return delta
}

export const isEmptyDelta = (delta: Delta): boolean => Object.keys(delta).length === 0
