import { Activity, ActionResult, Link, Node, Payload } from '../../../../contract'
import { logger } from '../../../platform/logger'
import { Close, PayloadSink, Subscriber, subscriberKey } from '../../OracleAdapter'
import { Places } from './domain/places'
import { fork } from './domain/random'
import { Scale, SupplyWorld } from './domain/model'
import { buildNetwork } from './domain/network'
import { advance } from './domain/simulation'
import { SCENARIOS, ScenarioId, Step, applyStep, dueSteps } from './domain/scenarios'
import { Projection } from './adapter/project'
import { Emitter, TICK_MS } from './adapter/emitter'
import { describe, impact } from './adapter/details'

export interface SupplyDeps {
  now: () => number
  setInterval: (run: () => void, ms: number) => unknown
  clearInterval: (handle: unknown) => void
  places: Places
}

export interface WorldKey {
  scale: Scale
  scenario: ScenarioId
  seed: number
}

export const keyOf = (key: WorldKey): string => `${key.scale}|${key.scenario}|${key.seed}`

// Payloads per second each feed is sent, under the boundary's 200 with room for bursts.
export const BUDGETS: Record<Scale, number> = { small: 60, medium: 100, large: 130, xl: 150 }

// Two simulated hours pass each wall second, so a simulated day takes 12 seconds and the tour about 8 minutes.
export const SIM_MS_PER_WALL_MS: number = 7200

// The longest wall gap one tick catches up, so a stalled process does not jump the story forward.
const MAX_CATCH_UP_MS: number = 1000

export const BACKLOG: number = 500

const SUMMARY_EVERY_MS: number = 60_000

interface Running {
  world: SupplyWorld
  projection: Projection
  emitter: Emitter
  timer: unknown
  lastWall: number
  pending: ReturnType<typeof applyStep>['events']
  sent: number
  summaryAt: number
}

/**
 * SupplyHub
 *
 * @description One demo world for every viewer of the same scale, storyline and seed: built when the first viewer
 *              opens it, stepped on a timer, and dropped when the last leaves. A late joiner gets the current graph
 *              and the recent exceptions, then the same payloads as everyone else.
 */

export class SupplyHub {

  private _sinks: Set<PayloadSink> = new Set()

  private _running: Running | undefined

  private _backlog: Activity[] = []

  constructor(private _key: WorldKey, private _deps: SupplyDeps) {}

  get running(): boolean { return this._running !== undefined }

  get viewers(): number { return this._sinks.size }

  private get _storyline(): string { return SCENARIOS[this._key.scenario].label }

  subscribe(sink: PayloadSink): Close {
    this._sinks.add(sink)
    if (!this._running) { this._start() }
    sink(this._snapshot())
    return () => {
      this._sinks.delete(sink)
      if (!this._sinks.size) { this._stop() }
    }
  }

  private _snapshot(): Payload {
    const running = this._running as Running
    const activities = this._backlog.filter((activity) => activity.node !== undefined || running.projection.hasLink(activity.source as string, activity.target as string))
    return { type: 'snapshot', graph: running.projection.snapshot(), at: new Date(this._deps.now()).toISOString(), activities }
  }

  private _start(): void {
    const world = buildNetwork(this._key.scale, this._key.seed, this._deps.places)
    const projection = new Projection(world, this._storyline)
    const emitter = new Emitter(world, projection, { budgetPerSecond: BUDGETS[this._key.scale], random: fork(this._key.seed, 'draws') })
    const now = this._deps.now()
    this._running = { world, projection, emitter, timer: undefined, lastWall: now, pending: [], sent: 0, summaryAt: now }
    this._running.timer = this._deps.setInterval(() => this.tick(), TICK_MS)
    logger.info({ demo: 'supplynetwork', world: keyOf(this._key), sites: world.sites.size, lanes: world.lanes.size }, 'demo world started')
  }

  private _stop(): void {
    if (!this._running) { return }
    this._deps.clearInterval(this._running.timer)
    logger.info({ demo: 'supplynetwork', world: keyOf(this._key) }, 'demo world stopped')
    this._running = undefined
    this._backlog = []
  }

  tick(): void {
    const running = this._running
    if (!running) { return }
    const wall = this._deps.now()
    const elapsed = Math.min(MAX_CATCH_UP_MS, Math.max(0, wall - running.lastWall))
    running.lastWall = wall
    const before = running.world.simMs
    const events = [...running.pending, ...advance(running.world, elapsed * SIM_MS_PER_WALL_MS)]
    running.pending = []
    dueSteps(SCENARIOS[this._key.scenario], before, running.world.simMs).forEach((step) => events.push(...applyStep(running.world, step).events))
    const { payloads, exceptions } = running.emitter.take(events, wall)
    payloads.forEach((payload) => this._sinks.forEach((sink) => sink(payload)))
    this._backlog.push(...exceptions)
    if (this._backlog.length > BACKLOG) { this._backlog.splice(0, this._backlog.length - BACKLOG) }
    running.sent += payloads.length
    if (wall - running.summaryAt >= SUMMARY_EVERY_MS) {
      logger.info({ demo: 'supplynetwork', world: keyOf(this._key), payloadsPerSecond: Math.round(running.sent * 1000 / (wall - running.summaryAt)), deferred: running.emitter.deferred, dropped: running.emitter.dropped }, 'demo world summary')
      running.sent = 0
      running.summaryAt = wall
    }
  }

  private _world(): SupplyWorld {
    if (!this._running) { throw new Error('The demo world is not running.') }
    return this._running.world
  }

  describe(target: Node | Link | undefined): ActionResult { return describe(this._world(), (target as Node | undefined)?.id, this._storyline) }

  impact(target: Node | Link | undefined): ActionResult { return impact(this._world(), (target as Node | undefined)?.id) }

  // Applies a step to this world now; its events go out with the next tick. Undefined when it changed nothing.
  control(step: Step): string | undefined {
    if (!this._running) { return undefined }
    const outcome = applyStep(this._running.world, step)
    this._running.pending.push(...outcome.events)
    return outcome.text
  }
}

/**
 * SupplyHubs
 *
 * @description The running worlds by scale, storyline and seed, and which world each viewer's feed is watching, so
 *              an action reaches the world its feed shows.
 */

export class SupplyHubs {

  private _hubs: Map<string, SupplyHub> = new Map()

  private _byFeed: Map<string, SupplyHub> = new Map()

  constructor(private _deps: SupplyDeps) {}

  subscribe(key: WorldKey, sink: PayloadSink, subscriber?: Subscriber): Close {
    const id = keyOf(key)
    let hub = this._hubs.get(id)
    if (!hub) {
      hub = new SupplyHub(key, this._deps)
      this._hubs.set(id, hub)
    }
    const close = hub.subscribe(sink)
    const feed = subscriber ? subscriberKey(subscriber) : undefined
    if (feed) { this._byFeed.set(feed, hub) }
    let closed = false
    return () => {
      if (closed) { return }
      closed = true
      close()
      if (feed && this._byFeed.get(feed) === hub) { this._byFeed.delete(feed) }
      if (!hub.viewers) { this._hubs.delete(id) }
    }
  }

  forFeed(subscriber: Subscriber | undefined): SupplyHub | undefined {
    return subscriber ? this._byFeed.get(subscriberKey(subscriber)) : undefined
  }

  running(): SupplyHub[] { return [...this._hubs.values()].filter((hub) => hub.running) }

  // A control reaches every running world, since an operator closing a hub means it for the whole room.
  control(step: Step): string {
    const hubs = this.running()
    if (!hubs.length) { return 'No demo world is running: open the supply network context first.' }
    const done = hubs.map((hub) => hub.control(step)).filter((text): text is string => !!text)
    if (!done.length) { return 'Nothing changed: every running world is already in that state.' }
    const text = done[0]
    return `${text[0].toUpperCase()}${text.slice(1)} in ${done.length} of ${hubs.length} running world${hubs.length === 1 ? '' : 's'}.`
  }
}
