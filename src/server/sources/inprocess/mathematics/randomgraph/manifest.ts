import { ManifestContext, ParamsSchema, ViewSpec } from '../../../../../contract'
import { GRAPH_MODELS, MAX_VERTICES, MIN_VERTICES } from '../domain/randomGraph'
import { SPEEDS } from '../playback/Player'

export const CONTEXT_ID: string = 'random-graph'

export const LABEL: string = 'Random graph'

export const params: ParamsSchema = {
  type: 'object',
  properties: {
    model: {
      type: 'string', title: 'Model', enum: [...GRAPH_MODELS], default: 'uniform',
      description: 'uniform: one random edge a step among n vertices; preferential: each new vertex joins two others in proportion to their degree; smallWorld: random shortcuts across a ring of near neighbours',
    },
    n: { type: 'integer', title: 'Vertices', minimum: MIN_VERTICES, maximum: MAX_VERTICES, default: 1000, description: `How many vertices the graph has, or grows to, from ${MIN_VERTICES} to ${MAX_VERTICES}` },
    seed: { type: 'integer', title: 'Seed', minimum: 1, maximum: 1000000, default: 1, description: 'The same seed gives the same graph, step for step' },
    speed: { type: 'integer', title: 'Steps a second', enum: [...SPEEDS], default: 25, description: 'How fast your own run grows the graph' },
  },
}

export const fields: NonNullable<ManifestContext['fields']> = {
  node: [
    { key: 'degree', label: 'Edges', type: 'number', role: 'primary' },
    { key: 'componentSize', label: 'Vertices in its component', type: 'number', role: 'position' },
    { key: 'component', label: 'Component, named by one of its vertices', role: 'detail' },
  ],
  activity: [
    { key: 'larger', label: 'Larger component', type: 'number' },
    { key: 'smaller', label: 'Smaller component', type: 'number' },
  ],
}

const ROUTINE_RETAIN = { count: 60 }

// Provisional: a join is notable once both components have at least this many vertices.
export const NOTABLE_MERGE: number = 20

export const kinds: NonNullable<ManifestContext['kinds']> = {
  node: [{ kind: 'Vertex', label: 'Vertex', plural: 'Vertices', magnitude: { from: 'degree', scale: 'sqrt', domain: [0, 100] } }],
  link: [{ kind: 'edge', label: 'is joined to', inverseLabel: 'is joined to' }],
  activity: [
    { kind: 'EdgeAdded', label: 'Edge added', outcome: 'ok', retain: ROUTINE_RETAIN },
    {
      kind: 'ComponentsMerged', label: 'Components joined', outcome: 'ok',
      salience: { from: 'smaller', steps: [[0, 'routine'], [NOTABLE_MERGE, 'notable']] }, magnitude: { from: 'smaller', scale: 'log', domain: [1, MAX_VERTICES / 2] },
    },
    { kind: 'GiantFormed', label: 'A component holds more than half', outcome: 'ok', salience: 'notable' },
  ],
}

// A graph of thousands of vertices spreads well beyond the default pose, so both views start further back.
const home: ViewSpec['home'] = { desktop: { position: [0, 50, 1400], target: [0, 50, 0] } }

export const views: ViewSpec[] = [
  { id: 'free', label: 'Free', space: { system: 'cartesian' }, home, unplaced: 'free', navigation: { desktop: 'orbit', headset: 'grab' } },
  {
    id: 'components', label: 'By component size',
    space: { system: 'cartesian', y: { property: 'componentSize', scale: 'log', domain: [1, MAX_VERTICES], range: [-150, 250], constraint: 'pin', label: 'Vertices in its component' } },
    home, unplaced: 'free',
    foundation: [{
      id: 'size', label: 'Component size', hint: 'Each vertex sits at the height of its component\'s size, so the giant component rises out of the small ones',
      primitive: 'axis', generate: { axis: 'y', ticks: { decades: true, minor: true } }, style: { color: 'ground.line', opacity: 0.7 },
    }],
    navigation: { desktop: 'orbit', headset: 'grab' },
  },
]
