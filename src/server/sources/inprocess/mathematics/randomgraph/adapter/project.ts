import { Activity, Link, Node, Payload } from '../../../../../../contract'
import { RandomGraphEvent, RandomGraphState } from '../../domain/randomGraph'
import { Projector } from '../../playback/Player'

const idOf = (v: number): string => `v${v}`

export const vertexOf = (state: RandomGraphState, v: number): Node => {
  const component = state.componentOf(v)
  return { id: idOf(v), label: String(v), kind: 'Vertex', attrs: { degree: state.degree(v), componentSize: state.sizeOf(component), component: idOf(component) } }
}

const edgeOf = (a: number, b: number): Link => ({ source: idOf(a), target: idOf(b), kind: 'edge' })

/**
 * randomGraphProjector
 *
 * @description Vertices with their degree and their component's size, and the edges so far. A batch of steps is one
 *              delta: the new vertices and edges, and every vertex whose degree or component changed, then
 *              milestones, then the edges' routine activity.
 */

export const randomGraphProjector = (): Projector<RandomGraphEvent, RandomGraphState> => {
  let count = 0
  const id = (): string => `r${++count}`
  return {
    snapshot: (state, at) => ({
      type: 'snapshot', at,
      graph: { nodes: Array.from({ length: state.vertices }, (_v, v) => vertexOf(state, v)), links: state.edges.map(([a, b]) => edgeOf(a, b)) },
    }),
    payloads: (events, state, at) => {
      const touched = new Set<number>(), components = new Set<number>(), links: Link[] = [], milestones: Activity[] = [], routine: Activity[] = []
      events.forEach((event) => {
        if (event.type === 'VertexAdded') { touched.add(event.v); return }
        const along = { source: idOf(event.a), target: idOf(event.b) }
        if (event.type === 'EdgeAdded') {
          links.push(edgeOf(event.a, event.b))
          touched.add(event.a).add(event.b)
          components.add(state.componentOf(event.a))
          routine.push({ id: id(), at, kind: 'EdgeAdded', ...along })
        } else if (event.type === 'ComponentsMerged') {
          milestones.push({ id: id(), at, kind: 'ComponentsMerged', ...along, attrs: { larger: event.sizes[0], smaller: event.sizes[1] }, label: `Components of ${event.sizes[0]} and ${event.sizes[1]} vertices joined` })
        } else {
          milestones.push({ id: id(), at, kind: 'GiantFormed', ...along, attrs: { larger: event.size }, label: `One component now holds ${event.size} of the ${state.n} vertices, more than half` })
        }
      })
      components.forEach((component) => state.members(component).forEach((v) => touched.add(v)))
      const delta: Payload[] = touched.size || links.length
        ? [{ type: 'delta', at, delta: { upsertNodes: [...touched].sort((a, b) => a - b).map((v) => vertexOf(state, v)), ...(links.length ? { upsertLinks: links } : {}) } }]
        : []
      return [...delta, ...milestones.map((activity): Payload => ({ type: 'activity', activity })), ...routine.map((activity): Payload => ({ type: 'activity', activity }))]
    },
  }
}
