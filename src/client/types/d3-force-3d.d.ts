declare module 'd3-force-3d' {

  export interface SimulationNode {
    index?: number
    x?: number
    y?: number
    z?: number
    vx?: number
    vy?: number
    vz?: number
    fx?: number | null
    fy?: number | null
    fz?: number | null
  }

  export interface SimulationLink<N extends SimulationNode> {
    source: N
    target: N
  }

  export interface Force<N extends SimulationNode> {
    (alpha: number): void
    initialize?(nodes: N[], ...args: unknown[]): void
  }

  export interface Simulation<N extends SimulationNode> {
    tick(iterations?: number): this
    stop(): this
    nodes(): N[]
    nodes(nodes: N[]): this
    alpha(): number
    alpha(alpha: number): this
    alphaMin(): number
    alphaMin(min: number): this
    alphaDecay(): number
    alphaDecay(decay: number): this
    alphaTarget(target: number): this
    velocityDecay(decay: number): this
    numDimensions(n: number): this
    force(name: string): Force<N> | undefined
    force(name: string, force: Force<N> | null): this
  }

  export interface LinkForce<N extends SimulationNode, L extends SimulationLink<N>> extends Force<N> {
    links(): L[]
    links(links: L[]): this
    distance(distance: number | ((link: L) => number)): this
  }

  export interface ManyBodyForce<N extends SimulationNode> extends Force<N> {
    strength(strength: number | ((node: N) => number)): this
    theta(theta: number): this
  }

  export interface CenterForce<N extends SimulationNode> extends Force<N> {
    strength(strength: number): this
  }

  export function forceSimulation<N extends SimulationNode>(nodes?: N[], numDimensions?: number): Simulation<N>
  export function forceLink<N extends SimulationNode, L extends SimulationLink<N>>(links?: L[]): LinkForce<N, L>
  export function forceManyBody<N extends SimulationNode>(): ManyBodyForce<N>
  export function forceCenter<N extends SimulationNode>(x?: number, y?: number, z?: number): CenterForce<N>
}
