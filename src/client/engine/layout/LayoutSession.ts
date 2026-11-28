import { forceCenter, forceLink, forceManyBody, forceSimulation, LinkForce, ManyBodyForce, Simulation, SimulationNode } from 'd3-force-3d'
import { LayoutParams, TopologyChange } from './layoutProtocol'

type SimNode = SimulationNode & { slot: number }

type SimLink = { source: SimNode, target: SimNode }

/**
 * LayoutSession
 *
 * @description The force simulation over slots; owns positions. Runs in the layout worker, or inline in tests
 */

export default class LayoutSession {

  private _params         : LayoutParams

  private _sim            : Simulation<SimNode>

  private _linkForce      : LinkForce<SimNode, SimLink>

  private _charge         : ManyBodyForce<SimNode>

  private _nodes          : Array<SimNode | undefined>    = []

  private _links          : Map<number, SimLink>          = new Map()

  private _running        : boolean                       = false

  private _paused         : boolean                       = false

  private _startedAt      : number                        = 0

  private _ticks          : number                        = 0

  private _now            : () => number

  constructor(params: LayoutParams, now: () => number = () => performance.now()) {

    this._params    = params
    this._now       = now
    this._linkForce = forceLink<SimNode, SimLink>([]).distance(params.linkDistance)
    this._charge    = forceManyBody<SimNode>().strength(params.charge).theta(params.theta)
    this._sim       = forceSimulation<SimNode>([], 3)
                        .stop()
                        .alphaMin(params.alphaMin)
                        .alphaDecay(params.alphaDecay)
                        .velocityDecay(params.velocityDecay)
                        .force('link', this._linkForce)
                        .force('charge', this._charge)
                        .force('center', forceCenter<SimNode>())
                        .alpha(0)
  }

  get running(): boolean { return this._running && !this._paused }

  get alpha(): number { return this._sim.alpha() }

  get nodeCount(): number { return this._sim.nodes().length }

  apply(change: TopologyChange): void {

    let nodesChanged = false,
        linksChanged = false

    ;(change.removeLinks || []).forEach((slot: number): void => {
      linksChanged = this._links.delete(slot) || linksChanged
    })

    ;(change.removeNodes || []).forEach((slot: number): void => {
      if (this._nodes[slot]) { this._nodes[slot] = undefined; nodesChanged = true }
    })

    ;(change.addNodes || []).forEach(({ slot, x, y, z }): void => {
      this._nodes[slot] = { slot, x, y, z, vx: 0, vy: 0, vz: 0 }
      nodesChanged = true
    })

    ;(change.addLinks || []).forEach(({ slot, source, target }): void => {
      const s = this._nodes[source], t = this._nodes[target]
      if (s && t) { this._links.set(slot, { source: s, target: t }); linksChanged = true }
    })

    if (nodesChanged) {
      const nodes = this._nodes.filter((node): node is SimNode => node !== undefined)
      this._charge.theta(nodes.length > this._params.largeGraphNodes ? this._params.largeGraphTheta : this._params.theta)
      this._sim.nodes(nodes)
    }

    if (nodesChanged || linksChanged) {
      this._linkForce.links([...this._links.values()])
    }

    if (change.alpha !== undefined && (nodesChanged || linksChanged)) { this.nudge(change.alpha) }
  }

  pin(slot: number, x: number, y: number, z: number): void {
    const node = this._nodes[slot]
    if (!node) { return }
    node.fx = x; node.fy = y; node.fz = z
    node.x = x; node.y = y; node.z = z
  }

  unpin(slot: number): void {
    const node = this._nodes[slot]
    if (!node) { return }
    node.fx = null; node.fy = null; node.fz = null
  }

  nudge(alpha: number): void {
    if (!this._sim.nodes().length) { return }
    this._sim.alpha(Math.max(this._sim.alpha(), alpha))
    this._running = true
    this._startedAt = this._now()
    this._ticks = 0
  }

  setPaused(paused: boolean): void { this._paused = paused }

  // Returns true when this tick ended the run.
  tick(): boolean {

    if (!this.running) { return false }

    this._sim.tick()
    this._ticks++

    const done = this._sim.alpha() < this._params.alphaMin
      || (this._now() - this._startedAt) > this._params.cooldownMs
      || this._ticks >= this._params.cooldownTicks

    if (done) { this._running = false }

    return done
  }

  write(positions: Float32Array): void {
    const nodes = this._nodes
    for (let slot = 0; slot < nodes.length; slot++) {
      const node = nodes[slot]
      if (!node || slot * 3 + 2 >= positions.length) { continue }
      positions[slot * 3] = node.x as number
      positions[slot * 3 + 1] = node.y as number
      positions[slot * 3 + 2] = node.z as number
    }
  }

  position(slot: number): [number, number, number] | undefined {
    const node = this._nodes[slot]
    return node ? [node.x as number, node.y as number, node.z as number] : undefined
  }
}
