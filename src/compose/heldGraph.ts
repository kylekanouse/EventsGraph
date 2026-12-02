import { Activity, Delta, Link, Node, kindsOf, linkKey, validateDelta } from '../contract'
import { Contribution, Props, Ref } from './World'
import { Occurrence } from './translate/translate'

const DEFAULT_TYPE: string = 'Node'

const DEFAULT_RELATION: string = 'link'

// A node's entity: its kind is the type; an id of the form `<kind>:<key>`, as a World names its nodes, gives the key.
export const refOf = (node: Pick<Node, 'id' | 'kind'>): Ref => {
  const type = node.kind ?? DEFAULT_TYPE
  return { type, key: node.id.startsWith(`${type}:`) && node.id.length > type.length + 1 ? node.id.slice(type.length + 1) : node.id }
}

const propsOf = (node: Node): Props => ({ ...node.attrs, ...(node.label !== undefined ? { label: node.label } : {}) })

/**
 * HeldGraph
 *
 * @description What one member source has said, as a viewer would hold it: a snapshot replaces it, a delta changes
 *              it by the graph rules (a delta that breaks them is refused and changes nothing). Read back as facts,
 *              its nodes are entities and its links relations; its activities are occurrences.
 */

export default class HeldGraph {

  private _nodes: Map<string, Node> = new Map()

  private _links: Map<string, Link> = new Map()

  node(id: string): Node | undefined { return this._nodes.get(id) }

  nodes(): Node[] { return [...this._nodes.values()] }

  links(): Link[] { return [...this._links.values()] }

  snapshot(graph: { nodes: Node[], links: Link[] }): void {
    this._nodes = new Map(graph.nodes.map((node) => [node.id, node]))
    this._links = new Map(graph.links.map((link) => [linkKey(link.source, link.target), link]))
  }

  // False when the delta breaks the graph rules.
  delta(delta: Delta): boolean {
    if (validateDelta(delta, (id) => this._nodes.has(id))) { return false }
    ;(delta.removeLinks ?? []).forEach(({ source, target }) => this._links.delete(linkKey(source, target)))
    ;(delta.removeNodes ?? []).forEach((id) => {
      this._nodes.delete(id)
      this._links.forEach((link, key) => { if (link.source === id || link.target === id) { this._links.delete(key) } })
    })
    ;(delta.upsertNodes ?? []).forEach((node) => this._nodes.set(node.id, node))
    ;(delta.upsertLinks ?? []).forEach((link) => this._links.set(linkKey(link.source, link.target), link))
    return true
  }

  contribution(): Contribution { return factsOf([...this._nodes.values()], [...this._links.values()], (id) => this._nodes.get(id)) }

  occurrence(activity: Activity): Occurrence | undefined {
    const at = Date.parse(activity.at)
    const common = {
      type: activity.kind, ...(Number.isFinite(at) ? { at } : {}), ...(activity.magnitude !== undefined ? { magnitude: activity.magnitude } : {}),
      ...(activity.label ? { label: activity.label } : {}), ...(activity.attrs ? { attrs: activity.attrs } : {}),
    }
    if (activity.node) {
      const node = this._nodes.get(activity.node)
      return node ? { ...common, on: refOf(node) } : undefined
    }
    const source = activity.source ? this._nodes.get(activity.source) : undefined, target = activity.target ? this._nodes.get(activity.target) : undefined
    return source && target ? { ...common, on: { from: refOf(source), to: refOf(target) } } : undefined
  }
}

// Nodes and links as facts; a link to a node neither list nor `known` names is left out.
export const factsOf = (nodes: ReadonlyArray<Node>, links: ReadonlyArray<Link>, known: (id: string) => Node | undefined = () => undefined): Contribution => {
  const byId = new Map(nodes.map((node) => [node.id, node]))
  const find = (id: string): Node | undefined => byId.get(id) ?? known(id)
  return {
    entities: nodes.map((node) => ({ ...refOf(node), props: propsOf(node) })),
    relations: links.flatMap((link) => {
      const from = find(link.source), to = find(link.target)
      if (!from || !to) { return [] }
      const kinds = kindsOf(link)
      return (kinds.length ? kinds : [DEFAULT_RELATION]).map((type) => ({ type, from: refOf(from), to: refOf(to) }))
    }),
  }
}
