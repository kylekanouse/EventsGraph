import { Activity, Payload } from '../../../../../contract'
import { Random } from '../domain/random'
import { DomainEvent, Lane, LaneKind, REGIONS, SupplyWorld, isTemporary } from '../domain/model'
import { Projection, SCENARIO_NODE } from './project'

export const TICK_MS: number = 100

// Exceptions waiting for room in a tick; past this the oldest delay gives way.
export const MAX_DEFERRED: number = 2000

// Structure changes go out at once; health and stock changes at most this often.
const DELTA_EVERY_MS: number = 1000

// How often each kind of lane is drawn, per unit of flow, so stores' replenishments make most of the background.
const DRAW_WEIGHT: Record<LaneKind, number> = { 'replenishes': 3, 'serves': 1, 'lane': 1, 'ships-via': 0.7, 'supplies': 0.3 }

const ROUTINE_KIND: Record<LaneKind, string> = { 'supplies': 'Delivery', 'ships-via': 'Shipment', 'lane': 'Shipment', 'serves': 'Shipment', 'replenishes': 'Replenishment' }

export const ROUTINE_KINDS: string[] = ['Delivery', 'Shipment', 'Replenishment']

export interface EmitterOptions {
  budgetPerSecond: number
  random: Random
}

export interface Emission {
  payloads: Payload[]
  // The exception activities among them, for a late joiner's backlog.
  exceptions: Activity[]
}

/**
 * Emitter
 *
 * @description Turns each tick's domain events into payloads within the feed's budget: at most one delta, then
 *              exceptions (deferred to later ticks when there is no room, never dropped until the queue is full),
 *              then routine flow drawn by volume to fill what is left. Routine flow is never queued, and no activity
 *              names a link the published graph does not hold.
 */

export class Emitter {

  private _queue: Activity[] = []

  private _dropped: number = 0

  private _lastDeltaAt: number = Number.NEGATIVE_INFINITY

  private _count: number = 0

  private _draw: { simMs: number, lanes: Lane[], cumulative: number[], total: number } | undefined

  constructor(private _world: SupplyWorld, private _projection: Projection, private _options: EmitterOptions) {}

  get budgetPerTick(): number { return Math.max(1, Math.floor(this._options.budgetPerSecond * TICK_MS / 1000)) }

  get deferred(): number { return this._queue.length }

  get dropped(): number { return this._dropped }

  private _id(): string { return `a${++this._count}` }

  private _onLane(lane: Lane | undefined, kind: string, at: string, label: string, attrs?: Activity['attrs']): Activity | undefined {
    return lane ? { id: this._id(), at, kind, source: lane.source, target: lane.target, label, ...(attrs ? { attrs } : {}) } : undefined
  }

  private _onNode(node: string, kind: string, at: string, label: string): Activity {
    return { id: this._id(), at, kind, node, label }
  }

  private _exception(event: DomainEvent, at: string): Activity | undefined {
    const name = (id: string): string => this._world.sites.get(id)?.name ?? id
    switch (event.type) {
      case 'StockedOut': return this._onNode(event.site, 'StockOut', at, `${name(event.site)}: out of stock`)
      case 'HubClosed': return this._onNode(event.site, 'HubClosed', at, `${name(event.site)} closed`)
      case 'HubReopened': return this._onNode(event.site, 'HubReopened', at, `${name(event.site)} reopened`)
      case 'SupplierFailed': return this._onNode(event.site, 'SupplierFailed', at, `${name(event.site)} failed`)
      case 'SupplierRestored': return this._onNode(event.site, 'SupplierRestored', at, `${name(event.site)} restored`)
      case 'DemandSpiked': return this._onNode(SCENARIO_NODE, 'DemandSpike', at, `Demand spike in ${REGIONS[event.region]} (×${event.factor})`)
      case 'DemandEased': return this._onNode(SCENARIO_NODE, 'DemandEased', at, `Demand back to normal in ${REGIONS[event.region]}`)
      case 'LaneDelayed': {
        const lane = this._world.lanes.get(event.lane)
        return this._onLane(lane, 'Delay', at, `Delay to ${name(lane?.target ?? '')}: about ${event.hours} h`, { hours: event.hours })
      }
      case 'ExpediteStarted': {
        const lane = this._world.lanes.get(event.lane)
        return this._onLane(lane, 'Expedite', at, `Expedite: ${name(lane?.target ?? '')} rerouted via ${name(lane?.source ?? '')}`)
      }
      default: return undefined
    }
  }

  private _defer(activity: Activity): void {
    this._queue.push(activity)
    if (this._queue.length <= MAX_DEFERRED) { return }
    const delay = this._queue.findIndex((queued) => queued.kind === 'Delay')
    this._queue.splice(delay < 0 ? 0 : delay, 1)
    this._dropped++
  }

  private _held(activity: Activity): boolean {
    return activity.node !== undefined || this._projection.hasLink(activity.source as string, activity.target as string)
  }

  private _weights(): NonNullable<Emitter['_draw']> {
    if (this._draw && this._draw.simMs === this._world.simMs && this._draw.lanes.every((lane) => this._world.lanes.has(lane.id))) { return this._draw }
    const lanes: Lane[] = [], cumulative: number[] = []
    let total = 0
    this._world.lanes.forEach((lane) => {
      if (lane.flow <= 0 || !this._projection.hasLink(lane.source, lane.target)) { return }
      total += lane.flow * DRAW_WEIGHT[lane.kind]
      lanes.push(lane)
      cumulative.push(total)
    })
    this._draw = { simMs: this._world.simMs, lanes, cumulative, total }
    return this._draw
  }

  private _routine(n: number, at: string): Activity[] {
    const { lanes, cumulative, total } = this._weights()
    if (!lanes.length || total <= 0) { return [] }
    const out: Activity[] = []
    for (let i = 0; i < n; i++) {
      const r = this._options.random.next() * total
      let lo = 0, hi = cumulative.length - 1
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (cumulative[mid] > r) { hi = mid } else { lo = mid + 1 }
      }
      const lane = lanes[lo]
      if (!this._projection.hasLink(lane.source, lane.target)) { continue }
      const volume = Math.max(1, Math.round(lane.flow / 12))
      const kind = isTemporary(lane) ? 'Expedite' : ROUTINE_KIND[lane.kind]
      out.push(this._onLane(lane, kind, at, `${kind}: ${volume} pallets`, { volume }) as Activity)
    }
    return out
  }

  take(events: DomainEvent[], wallMs: number): Emission {
    const at = new Date(wallMs).toISOString()
    const budget = this.budgetPerTick
    const payloads: Payload[] = [], exceptions: Activity[] = []
    events.forEach((event) => {
      const activity = this._exception(event, at)
      if (activity) { this._defer(activity) }
    })
    const structural = events.some((event) => event.type === 'LaneAdded' || event.type === 'LaneRemoved')
    if (structural || wallMs - this._lastDeltaAt >= DELTA_EVERY_MS) {
      const delta = this._projection.changes()
      if (delta) {
        payloads.push({ type: 'delta', delta, at })
        this._lastDeltaAt = wallMs
      }
    }
    while (payloads.length < budget && this._queue.length) {
      const activity = this._queue.shift() as Activity
      if (!this._held(activity)) { continue }
      payloads.push({ type: 'activity', activity })
      exceptions.push(activity)
    }
    this._routine(budget - payloads.length, at).forEach((activity) => payloads.push({ type: 'activity', activity }))
    return { payloads, exceptions }
  }
}
