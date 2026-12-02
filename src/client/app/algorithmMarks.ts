import type { Edge } from '../viewmodel/algorithms'

export interface MarkPlace { at: [number, number, number], radius: number }

// Arms longer than the body, so a node's mark shows outside it from any side.
const ARM: number = 1.8

/**
 * AlgorithmMarks
 *
 * @description What a graph algorithm has found so far: the edges it went along and the nodes it reached, held until
 *              cleared. Its geometry follows the nodes wherever they are now: a segment along each edge and a cross
 *              of three arms through each node.
 */

export default class AlgorithmMarks {

  private _nodes : Set<string> = new Set()

  private _edges : Edge[]      = []

  get empty(): boolean { return !this._nodes.size && !this._edges.length }

  add(mark: { edge?: Edge, node?: string }): void {
    if (mark.edge) { this._edges.push(mark.edge); this._nodes.add(mark.edge.source); this._nodes.add(mark.edge.target) }
    if (mark.node) { this._nodes.add(mark.node) }
  }

  clear(): void { this._nodes = new Set(); this._edges = [] }

  geometry(place: (id: string) => MarkPlace | undefined): { edges: Float32Array, crosses: Float32Array } {
    const edges: number[] = [], crosses: number[] = []
    this._edges.forEach(({ source, target }) => {
      const a = place(source), b = place(target)
      if (a && b) { edges.push(...a.at, ...b.at) }
    })
    this._nodes.forEach((id) => {
      const found = place(id)
      if (!found) { return }
      const [x, y, z] = found.at, r = found.radius * ARM
      crosses.push(x - r, y, z, x + r, y, z, x, y - r, z, x, y + r, z, x, y, z - r, x, y, z + r)
    })
    return { edges: new Float32Array(edges), crosses: new Float32Array(crosses) }
  }
}
