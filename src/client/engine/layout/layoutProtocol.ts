export interface LayoutParams {
  linkDistance: number
  charge: number
  // Barnes–Hut accuracy for the charge force: d3's default up to largeGraphNodes, the coarser largeGraphTheta above it.
  theta: number
  largeGraphTheta: number
  largeGraphNodes: number
  // How far a local nudge reaches from the changed nodes, in links.
  localHops: number
  alphaMin: number
  alphaDecay: number
  velocityDecay: number
  // The layout stops at whichever comes first: alpha below alphaMin, cooldownMs, or cooldownTicks.
  cooldownMs: number
  cooldownTicks: number
  ticksPerSecond: number
  framesPerSecond: number
}

export interface TopologyChange {
  removeLinks?: number[]
  removeNodes?: number[]
  addNodes?: Array<{ slot: number, x: number, y: number, z: number, charge?: number }>
  addLinks?: Array<{ slot: number, source: number, target: number, distance?: number }>
  updateNodes?: Array<{ slot: number, charge?: number }>
  updateLinks?: Array<{ slot: number, distance?: number }>
  // Raise alpha to at least this; 1 restarts the layout, a small value nudges it.
  alpha?: number
  // 'local' moves only the nodes near the change and holds the rest still for that run.
  scope?: 'global' | 'local'
}

export type Axis = 'x' | 'y' | 'z'

// Axes held at a value; an axis left out moves under the forces.
export type AxisConstraint = Partial<Record<Axis, number>>

// Where positioning forces draw a node: towards a value on each named axis, or towards a distance from the origin.
export interface PullTarget extends Partial<Record<Axis, number>> {
  radius?: number
  strength?: number
}

export interface LayoutForces {
  // Centring moves the whole graph to the origin; a space that places nodes turns it off.
  center: boolean
}

export type ToLayout =
  | { type: 'init', capacity: number, params: LayoutParams }
  | { type: 'topology', version: number, capacity: number, change: TopologyChange }
  // travelMs: the named axes move from where the node is to their values over this long, instead of at once.
  | { type: 'constrain', slot: number, axes: AxisConstraint, travelMs?: number }
  | { type: 'pull', slot: number, target?: PullTarget }
  | { type: 'forces', forces: LayoutForces }
  | { type: 'nudge', alpha: number }
  | { type: 'setRunning', running: boolean }
  | { type: 'returnBuffer', buffer: Float32Array }
  | { type: 'dispose' }

export type FromLayout =
  | { type: 'frame', frameNo: number, topologyVersion: number, positions: Float32Array, alpha: number, msPerTick: number }
  | { type: 'settled', frameNo: number, topologyVersion: number }

export interface LayoutPort {
  postMessage(message: unknown, transfer?: Transferable[]): void
  onmessage: ((event: { data: any }) => void) | null
}

export const DEFAULT_LAYOUT_PARAMS: LayoutParams = {
  linkDistance: 30,
  charge: -30,
  theta: 0.9,
  largeGraphTheta: 1.5,
  largeGraphNodes: 2000,
  localHops: 1,
  alphaMin: 0.001,
  alphaDecay: 0.0228,
  velocityDecay: 0.4,
  cooldownMs: 30000,
  cooldownTicks: 5000,
  ticksPerSecond: 60,
  framesPerSecond: 30,
}
