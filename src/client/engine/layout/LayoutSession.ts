import {
  CenterForce, Force, forceCenter, forceLink, forceManyBody, forceSimulation, LinkForce, ManyBodyForce, Simulation, SimulationNode,
} from 'd3-force-3d'
import { Axis, AxisConstraint, LayoutForces, LayoutParams, PullTarget, TopologyChange } from './layoutProtocol'

interface Travel { from: AxisConstraint, startedAt: number, ms: number }

type SimNode = SimulationNode & { slot: number, charge?: number, fixed?: AxisConstraint, pull?: PullTarget, held?: boolean, travel?: Travel }

const AXES: Axis[] = ['x', 'y', 'z']

const DEFAULT_PULL_STRENGTH: number = 0.1

const fixedAll = (node: SimNode): boolean => AXES.every((axis) => node.fixed?.[axis] !== undefined)

// Draws each node with a pull target towards it: per axis, and towards a distance from the origin. d3's own
// positioning forces turn a node without a target into NaN, so this skips such nodes instead.
const forcePull = (): Force<SimNode> => {
  let nodes: SimNode[] = []
  const force = (alpha: number): void => {
    for (const node of nodes) {
      const pull = node.pull
      if (!pull) { continue }
      const k = (pull.strength ?? DEFAULT_PULL_STRENGTH) * alpha
      if (pull.x !== undefined) { node.vx = (node.vx ?? 0) + (pull.x - (node.x ?? 0)) * k }
      if (pull.y !== undefined) { node.vy = (node.vy ?? 0) + (pull.y - (node.y ?? 0)) * k }
      if (pull.z !== undefined) { node.vz = (node.vz ?? 0) + (pull.z - (node.z ?? 0)) * k }
      if (pull.radius !== undefined) {
        const x = node.x ?? 0, y = node.y ?? 0, z = node.z ?? 0, r = Math.hypot(x, y, z) || 1e-6, s = (pull.radius - r) * k / r
        node.vx = (node.vx ?? 0) + (x || 1e-6) * s
        node.vy = (node.vy ?? 0) + y * s
        node.vz = (node.vz ?? 0) + z * s
      }
    }
  }
  force.initialize = (initial: SimNode[]): void => { nodes = initial }
  return force
}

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

  private _centering      : boolean                       = true


  private _nodes          : Array<SimNode | undefined>    = []

  private _links          : Map<number, SimLink>          = new Map()

  private _adjacency      : Map<number, Map<number, number>> = new Map()

  // Slots a local nudge lets move; every other node is held still until the run ends.
  private _moving         : Set<number> | undefined

  private _running        : boolean                       = false

  // Nodes held on all three axes; when it equals the node count there is nothing for the forces to move.
  private _pinned         : number                        = 0

  // A run ended early because every node was pinned keeps its alpha, and resumes once a node is freed.
  private _suspended      : boolean                       = false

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
                          .force('pull', forcePull())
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

  // Each axis is held at its constraint (on the way to it while travelling), at its current position while the node
  // is held for a local run, or free.
  private _settle(node: SimNode): void {
    const at = (axis: Axis): number | undefined => {
      const to = node.fixed?.[axis], from = node.travel?.from[axis]
      if (to === undefined || from === undefined || !node.travel) { return to }
      const t = Math.min(1, Math.max(0, (this._now() - node.travel.startedAt) / node.travel.ms))
      const eased = t * t * (3 - 2 * t)
      return from + (to - from) * eased
    }
    node.fx = at('x') ?? (node.held ? node.x : null)
    node.fy = at('y') ?? (node.held ? node.y : null)
    node.fz = at('z') ?? (node.held ? node.z : null)
  }

  private _travelling: Set<SimNode> = new Set()

  // Moves each travelling node a step along its way, and ends the travel of those that have arrived.
  private _travel(): void {
    this._travelling.forEach((node) => {
      this._settle(node)
      if (node.travel && this._now() - node.travel.startedAt >= node.travel.ms) {
        node.travel = undefined
        this._travelling.delete(node)
        this._settle(node)
      }
    })
  }

  private _setNode(slot: number, node: SimNode | undefined): void {
    const before = this._nodes[slot]
    if (before && fixedAll(before)) { this._pinned-- }
    this._nodes[slot] = node
  }

  private _allPinned(): boolean {
    const count = this._sim.nodes().length
    return count > 0 && this._pinned === count
  }

  private _hold(node: SimNode): void {
    if (node.held || fixedAll(node)) { return }
    node.held = true
    this._settle(node)
  }

  private _release(): void {
    this._center.strength(this._centering ? 1 : 0)
    this._nodes.forEach((node: SimNode | undefined): void => {
      if (!node?.held) { return }
      node.held = false
      this._settle(node)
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
      this._setNode(slot, undefined)
      touched.delete(slot)
      nodesChanged = true
    })

    ;(change.addNodes || []).forEach(({ slot, x, y, z, charge }): void => {
      this._setNode(slot, { slot, x, y, z, vx: 0, vy: 0, vz: 0, charge })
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
        if (node.held) { node.held = false; this._settle(node) }
      } else {
        this._hold(node)
      }
    })

    this._start(alpha)
  }

  // Replaces the node's constraint: the named axes jump to their values, or travel there over travelMs, and stay there;
  // the others are free.
  constrain(slot: number, axes: AxisConstraint, travelMs?: number): void {
    const node = this._nodes[slot]
    if (!node) { return }
    const wasPinned = fixedAll(node)
    const fixed: AxisConstraint = {}, from: AxisConstraint = {}
    AXES.forEach((axis) => {
      const value = axes[axis]
      if (value === undefined || !Number.isFinite(value)) { return }
      fixed[axis] = value
      if (travelMs && travelMs > 0) { from[axis] = node[axis] as number } else { node[axis] = value }
    })
    node.fixed = Object.keys(fixed).length ? fixed : undefined
    node.travel = travelMs && travelMs > 0 && Object.keys(from).length ? { from, startedAt: this._now(), ms: travelMs } : undefined
    if (node.travel) { this._travelling.add(node) } else { this._travelling.delete(node) }
    this._settle(node)
    const pinned = fixedAll(node)
    if (pinned !== wasPinned) { this._pinned += pinned ? 1 : -1 }
    if (node.travel) { this._start(this._sim.alpha()) } else if (this._suspended && !pinned) { this._start(this._sim.alpha()) }
  }

  get travelling(): boolean { return this._travelling.size > 0 }

  pull(slot: number, target: PullTarget | undefined): void {
    const node = this._nodes[slot]
    if (!node) { return }
    node.pull = target
  }

  setForces(forces: LayoutForces): void {
    this._centering = forces.center
    if (!this._moving) { this._center.strength(forces.center ? 1 : 0) }
  }

  nudge(alpha: number): void {
    this._release()
    this._start(alpha)
  }

  private _start(alpha: number): void {
    if (!this._sim.nodes().length) { return }
    this._sim.alpha(Math.max(this._sim.alpha(), alpha))
    this._suspended = false
    this._running = true
    this._startedAt = this._now()
    this._ticks = 0
  }

  setPaused(paused: boolean): void { this._paused = paused }

  // Returns true when this tick ended the run.
  tick(): boolean {

    if (!this.running) { return false }

    this._travel()
    this._sim.tick()
    this._ticks++

    const pinned = this._allPinned()

    const done = !this.travelling && (pinned
      || this._sim.alpha() < this._params.alphaMin
      || (this._now() - this._startedAt) > this._params.cooldownMs
      || this._ticks >= this._params.cooldownTicks)

    if (done) {
      this._running = false
      this._suspended = pinned && this._sim.alpha() >= this._params.alphaMin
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
