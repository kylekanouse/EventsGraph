import { Activity, Delta, IdentityEvent, Link, Node, linkKey, validateDelta, validateIdentity, validateSnapshot } from '../../contract'

export interface GraphLimits {
  maxNodes: number
  maxLinks: number
}

// Bounds the copy each feed keeps on the server; one message is already bounded by the contract.
export const DEFAULT_GRAPH_LIMITS: GraphLimits = { maxNodes: 100000, maxLinks: 200000 }

export type GraphCheck = { ok: true } | { ok: false, reason: string }

const ok: GraphCheck = { ok: true }
const reject = (reason: string): GraphCheck => ({ ok: false, reason })

/**
 * GraphState
 *
 * @description The graph one feed has sent its viewer so far. Applies the same rules as the client's scene, so a
 *              message it accepts is one the scene can apply, and a message it rejects changes nothing.
 */

export default class GraphState {

  private _nodes          : Map<string, Node>        = new Map()

  private _links          : Map<string, Link>        = new Map()

  private _linksOf        : Map<string, Set<string>>   = new Map()

  private _limits         : GraphLimits

  constructor(limits: GraphLimits = DEFAULT_GRAPH_LIMITS) {
    this._limits = limits
  }

  get nodeCount(): number { return this._nodes.size }

  get linkCount(): number { return this._links.size }

  hasNode(id: string): boolean { return this._nodes.has(id) }

  hasLink(source: string, target: string): boolean { return this._links.has(linkKey(source, target)) }

  node(id: string): Node | undefined { return this._nodes.get(id) }

  link(source: string, target: string): Link | undefined { return this._links.get(linkKey(source, target)) }

  toGraph(): { nodes: Node[], links: Link[] } {
    return { nodes: [...this._nodes.values()], links: [...this._links.values()] }
  }

  private _overLimits(nodes: number, links: number): string | undefined {
    if (nodes > this._limits.maxNodes) { return `the graph would hold ${nodes} nodes, above ${this._limits.maxNodes}` }
    if (links > this._limits.maxLinks) { return `the graph would hold ${links} links, above ${this._limits.maxLinks}` }
    return undefined
  }

  private _adjacent(id: string): Set<string> {
    let keys = this._linksOf.get(id)
    if (!keys) { keys = new Set(); this._linksOf.set(id, keys) }
    return keys
  }

  private _upsertLink(link: Link): void {
    const key = linkKey(link.source, link.target)
    this._links.set(key, link)
    this._adjacent(link.source).add(key)
    this._adjacent(link.target).add(key)
  }

  private _removeLink(key: string): void {
    const link = this._links.get(key)
    if (!link) { return }
    this._links.delete(key)
    this._linksOf.get(link.source)?.delete(key)
    this._linksOf.get(link.target)?.delete(key)
  }

  private _removeNode(id: string): void {
    if (!this._nodes.has(id)) { return }
    ;[...(this._linksOf.get(id) || [])].forEach((key) => this._removeLink(key))
    this._linksOf.delete(id)
    this._nodes.delete(id)
  }

  applySnapshot(graph: { nodes: Node[], links: Link[] }): GraphCheck {

    const reason = validateSnapshot(graph) || this._overLimits(graph.nodes.length, graph.links.length)
    if (reason) { return reject(reason) }

    this._nodes = new Map(graph.nodes.map((node) => [node.id, node]))
    this._links = new Map()
    this._linksOf = new Map()
    graph.links.forEach((link) => this._upsertLink(link))

    return ok
  }

  // Removals apply first (links, then nodes with their links), then node and link upserts, the order the scene uses.
  applyDelta(delta: Delta, identity?: IdentityEvent[]): GraphCheck {

    const invalid = validateDelta(delta, (id) => this._nodes.has(id)) ?? validateIdentity(identity, delta, (id) => this._nodes.has(id))
    if (invalid) { return reject(invalid) }

    const removedNodes = new Set((delta.removeNodes || []).filter((id) => this._nodes.has(id))),
          removedLinks = new Set<string>()

    ;(delta.removeLinks || []).forEach(({ source, target }) => {
      const key = linkKey(source, target)
      if (this._links.has(key)) { removedLinks.add(key) }
    })
    removedNodes.forEach((id) => this._linksOf.get(id)?.forEach((key) => removedLinks.add(key)))

    const addedNodes = new Set((delta.upsertNodes || []).map((node) => node.id).filter((id) => !this._nodes.has(id))),
          addedLinks = new Set((delta.upsertLinks || []).map((link) => linkKey(link.source, link.target))
            .filter((key) => !this._links.has(key) || removedLinks.has(key)))

    const over = this._overLimits(
      this._nodes.size - removedNodes.size + addedNodes.size,
      this._links.size - removedLinks.size + addedLinks.size,
    )
    if (over) { return reject(over) }

    ;(delta.removeLinks || []).forEach(({ source, target }) => this._removeLink(linkKey(source, target)))
    removedNodes.forEach((id) => this._removeNode(id))
    ;(delta.upsertNodes || []).forEach((node) => this._nodes.set(node.id, node))
    ;(delta.upsertLinks || []).forEach((link) => this._upsertLink(link))

    return ok
  }

  checkActivity(activity: Activity): GraphCheck {
    if (activity.node !== undefined) {
      return this._nodes.has(activity.node) ? ok : reject(`unknown node ${activity.node}`)
    }
    const key = linkKey(activity.source as string, activity.target as string)
    return this._links.has(key) ? ok : reject(`unknown link ${key}`)
  }
}
