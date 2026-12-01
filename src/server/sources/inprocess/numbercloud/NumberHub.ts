import { Activity, Payload } from '../../../../contract'
import { logger } from '../../../platform/logger'
import { Close, PayloadSink } from '../../OracleAdapter'
import { fork } from '../supplynetwork/domain/random'
import { Integers, Size, integersFor } from './domain/integers'
import { graphFor } from './adapter/project'
import { BUDGETS, ROUTINE_KINDS, Sieve, Story, StoryId, TICK_MS, Walks, sieveOrder } from './adapter/activity'

export interface NumberDeps {
  now: () => number
  setInterval: (run: () => void, ms: number) => unknown
  clearInterval: (handle: unknown) => void
}

export interface StreamKey {
  size: Size
  story: StoryId
}

export const keyOf = (key: StreamKey): string => `${key.size}|${key.story}`

export const BACKLOG: number = 500

const orders: Map<number, Int32Array> = new Map()

const orderFor = (integers: Integers): Int32Array => {
  let found = orders.get(integers.N)
  if (!found) {
    found = sieveOrder(integers)
    orders.set(integers.N, found)
  }
  return found
}

const storyFor = (key: StreamKey, nextId: () => string): Story => {
  const integers = integersFor(key.size)
  return key.story === 'sieve'
    ? new Sieve(integers, orderFor(integers), nextId)
    : new Walks(integers, fork(1, `numbercloud:${key.size}:walks`), nextId)
}

export class NumberHub {

  private _sinks: Set<PayloadSink> = new Set()

  private _timer: unknown

  private _story: Story | undefined

  private _backlog: Activity[] = []

  private _count: number = 0

  constructor(private _key: StreamKey, private _deps: NumberDeps) {}

  get running(): boolean { return this._story !== undefined }

  get viewers(): number { return this._sinks.size }

  subscribe(sink: PayloadSink): Close {
    this._sinks.add(sink)
    if (!this._story) { this._start() }
    sink(this._snapshot())
    return () => {
      this._sinks.delete(sink)
      if (!this._sinks.size) { this._stop() }
    }
  }

  private _snapshot(): Payload {
    return { type: 'snapshot', graph: graphFor(this._key.size), at: new Date(this._deps.now()).toISOString(), activities: [...this._backlog] }
  }

  private _start(): void {
    this._story = storyFor(this._key, () => `a${++this._count}`)
    this._timer = this._deps.setInterval(() => this.tick(), TICK_MS)
    logger.info({ demo: 'numbercloud', stream: keyOf(this._key) }, 'demo stream started')
  }

  private _stop(): void {
    if (!this._story) { return }
    this._deps.clearInterval(this._timer)
    logger.info({ demo: 'numbercloud', stream: keyOf(this._key) }, 'demo stream stopped')
    this._story = undefined
    this._backlog = []
  }

  tick(): void {
    if (!this._story) { return }
    const budget = Math.max(1, Math.floor(BUDGETS[this._key.size] * TICK_MS / 1000))
    const activities = this._story.take(budget, new Date(this._deps.now()).toISOString())
    activities.forEach((activity) => {
      const payload: Payload = { type: 'activity', activity }
      this._sinks.forEach((sink) => sink(payload))
      if (!ROUTINE_KINDS.includes(activity.kind)) { this._backlog.push(activity) }
    })
    if (this._backlog.length > BACKLOG) { this._backlog.splice(0, this._backlog.length - BACKLOG) }
  }
}

export class NumberHubs {

  private _hubs: Map<string, NumberHub> = new Map()

  constructor(private _deps: NumberDeps) {}

  subscribe(key: StreamKey, sink: PayloadSink): Close {
    const id = keyOf(key)
    let hub = this._hubs.get(id)
    if (!hub) {
      hub = new NumberHub(key, this._deps)
      this._hubs.set(id, hub)
    }
    const close = hub.subscribe(sink)
    let closed = false
    return () => {
      if (closed) { return }
      closed = true
      close()
      if (!hub.viewers) { this._hubs.delete(id) }
    }
  }

  running(): NumberHub[] { return [...this._hubs.values()].filter((hub) => hub.running) }
}
