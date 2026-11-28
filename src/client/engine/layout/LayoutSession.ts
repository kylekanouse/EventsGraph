import {
  CenterForce, forceCenter, forceLink, forceManyBody, forceSimulation, LinkForce, ManyBodyForce, Simulation, SimulationNode,
} from 'd3-force-3d'
import { LayoutParams, TopologyChange } from './layoutProtocol'

type SimNode = SimulationNode & { slot: number, charge?: number, pinned?: boolean, held?: boolean }

type SimLink = { slot: number, source: SimNode, target: SimNode, distance?: number }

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

  private _center         : CenterForce<SimNode>

  private _nodes          : Array<SimNode | undefined>    = []

  private _links          : Map<number, SimLink>          = new Map()

  private _adjacency      : Map<number, Map<number, number>> = new Map()

  // Slots a local nudge lets move; every other node is held still until the run ends.
  private _moving         : Set<number> | undefined

  private _running        : boolean                       = false

  private _paused         : boolean                       = false

  private _startedAt      : number                        = 0

  private _ticks          : number                        = 0

  private _now            : () => number

  private _chargeOf       : (node: SimNode) => number

  private _distanceOf     : (link: SimLink) => number

  constructor(params: LayoutParams, now: () => number = () => performance.now()) {

    this._params      = params
    this._now         = now
    this._chargeOf    = (node: SimNode): number => node.charge ?? params.charge
    this._distanceOf  = (link: SimLink): number => link.distance ?? params.linkDistance
    this._linkForce   = forceLink<SimNode, SimLink>([]).distance(this._distanceOf)
    this._charge      = forceManyBody<SimNode>().strength(this._chargeOf).theta(params.theta)
    this._center      = forceCenter<SimNode>()
    this._sim         = forceSimulation<SimNode>([], 3)
                          .stop()
                          .alphaMin(params.alphaMin)
                          .alphaDecay(params.alphaDecay)
                          .velocityDecay(params.velocityDecay)
                          .force('link', this._linkForce)
                          .force('charge', this._charge)
                          .force('center', this._center)
                          .alpha(0)
  }

  get running(): boolean { return this._running && !this._paused }

  get alpha(): number { return this._sim.alpha() }

  get nodeCount(): number { return this._sim.nodes().length }

  /**
   * ########################################################## PRIVATE
   */

  private _connect(link: SimLink, by: 1 | -1): void {
    const a = link.source.slot, b = link.target.slot
    for (const [from, to] of [[a, b], [b, a]]) {
      let counts = this._adjacency.get(from)
      if (!counts) { counts = new Map(); this._adjacency.set(from, counts) }
      const next = (counts.get(to) || 0) + by
      if (next > 0) { counts.set(to, next) } else { counts.delete(to) }
      if (a === b) { break }
    }
  }

  private _within(seeds: Iterable<number>, hops: number): Set<number> {
    const reached = new Set<number>(seeds)
    let frontier = [...reached]
    for (let hop = 0; hop < hops && frontier.length; hop++) {
      const next: number[] = []
      frontier.forEach((slot: number): void => {
        this._adjacency.get(slot)?.forEach((_count: number, other: number): void => {
          if (!reached.has(other)) { reached.add(other); next.push(other) }
        })
      })
      frontier = next
    }
    return reached
  }

  private _hold(node: SimNode): void {
    if (node.pinned || node.held) { return }
    node.held = true
    node.fx = node.x; node.fy = node.y; node.fz = node.z
  }

  private _release(): void {
    this._center.strength(1)
    this._nodes.forEach((node: SimNode | undefined): void => {
      if (!node?.held) { return }
      node.held = false
      if (!node.pinned) { node.fx = null; node.fy = null; node.fz = null }
    })
    this._moving = undefined
  }

  /**
   * ########################################################## PUBLIC
   */

  apply(change: TopologyChange): void {

    let nodesChanged = false,
        linksChanged = false,
        forcesChanged = false

    const touched = new Set<number>()

    ;(change.removeLinks || []).forEach((slot: number): void => {
      const link = this._links.get(slot)
      if (!link) { return }
      this._links.delete(slot)
      this._connect(link, -1)
      touched.add(link.source.slot); touched.add(link.target.slot)
      linksChanged = true
    })

    ;(change.removeNodes || []).forEach((slot: number): void => {
      if (!this._nodes[slot]) { return }
      this._adjacency.get(slot)?.forEach((_count: number, other: number) => touched.add(other))
      this._adjacency.delete(slot)
      this._nodes[slot] = undefined
      touched.delete(slot)
      nodesChanged = true
    })

    ;(change.addNodes || []).forEach(({ slot, x, y, z, charge }): void => {
      this._nodes[slot] = { slot, x, y, z, vx: 0, vy: 0, vz: 0, charge }
      touched.add(slot)
      nodesChanged = true
    })

    ;(change.addLinks || []).forEach(({ slot, source, target, distance }): void => {
      const s = this._nodes[source], t = this._nodes[target]
      if (!s || !t) { return }
      const link = { slot, source: s, target: t, distance }
      this._links.set(slot, link)
      this._connect(link, 1)
      touched.add(source); touched.add(target)
      linksChanged = true
    })

    ;(change.updateNodes || []).forEach(({ slot, charge }): void => {
      const node = this._nodes[slot]
      if (node && node.charge !== charge) { node.charge = charge; touched.add(slot); forcesChanged = true }
    })

    ;(change.updateLinks || []).forEach(({ slot, distance }): void => {
      const link = this._links.get(slot)
      if (link && link.distance !== distance) { link.distance = distance; touched.add(link.source.slot); touched.add(link.target.slot); forcesChanged = true }
    })

    if (nodesChanged) {
      const nodes = this._nodes.filter((node): node is SimNode => node !== undefined)
      this._charge.theta(nodes.length > this._params.largeGraphNodes ? this._params.largeGraphTheta : this._params.theta)
      this._sim.nodes(nodes)
    }

    if (nodesChanged || linksChanged) {
      this._linkForce.links([...this._links.values()])
    } else if (forcesChanged) {
      // d3 caches per-node strengths and per-link distances when a force is initialised.
      this._charge.strength(this._chargeOf)
      this._linkForce.distance(this._distanceOf)
    }

    if (change.alpha === undefined || !(nodesChanged || linksChanged || forcesChanged)) { return }

    if (change.scope === 'local') {
      this.nudgeLocal(touched, change.alpha)
    } else {
      this.nudge(change.alpha)
    }
  }

  // Re-energises only the nodes within params.localHops of the changed ones; the rest hold still for this run.
  nudgeLocal(changed: Iterable<number>, alpha: number): void {

    const fresh = this._within(changed, this._params.localHops)

    if (this._running && !this._moving) {
      this.nudge(alpha)
      return
    }

    this._moving = new Set([...(this._moving || []), ...fresh])

    // With most nodes held, centring would shift the few free ones by the whole graph's offset.
    this._center.strength(0)

    this._nodes.forEach((node: SimNode | undefined): void => {
      if (!node) { return }
      if (this._moving?.has(node.slot)) {
        if (node.held) { node.held = false; if (!node.pinned) { node.fx = null; node.fy = null; node.fz = null } }
      } else {
        this._hold(node)
      }
    })

    this._start(alpha)
  }

  pin(slot: number, x: number, y: number, z: number): void {
    const node = this._nodes[slot]
    if (!node) { return }
    node.pinned = true
    node.fx = x; node.fy = y; node.fz = z
    node.x = x; node.y = y; node.z = z
  }

  unpin(slot: number): void {
    const node = this._nodes[slot]
    if (!node) { return }
    node.pinned = false
    if (!node.held) { node.fx = null; node.fy = null; node.fz = null }
  }

  nudge(alpha: number): void {
    this._release()
    this._start(alpha)
  }

  private _start(alpha: number): void {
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

    if (done) {
      this._running = false
      this._release()
    }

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
