import { Payload } from '../../../../../contract'
import { logger } from '../../../../platform/logger'
import { Close, PayloadSink, Subscriber, subscriberKey } from '../../../OracleAdapter'
import { Process, finished } from '../domain/process'

// Steps a second.
export const SPEEDS = [1, 2, 5, 10, 25] as const

export type Speed = typeof SPEEDS[number]

export const TICK_MS: number = 100

// The feed boundary admits 200 payloads a second; a tick stays well inside its share.
export const PAYLOADS_PER_TICK: number = 12

export interface PlaybackDeps {
  now: () => number
  setInterval: (run: () => void, ms: number) => unknown
  clearInterval: (handle: unknown) => void
}

// Deltas come first in what `payloads` returns, then milestones, then routine activity, so a tick over its budget
// drops only routine activity.
export interface Projector<E, S> {
  snapshot(state: S, at: string): Payload
  payloads(events: E[], state: S, at: string): Payload[]
}

export type StatefulProcess<E, S> = Process<E> & { state(): S }

export type PlayState = 'playing' | 'paused'

export interface PlayerOptions {
  // Steps that touch many nodes are sent together at most this often, as one delta and its activities.
  batchMs?: number
}

/**
 * Player
 *
 * @description One viewer's own run of a process: played, paused, stepped, stepped back and restarted by that viewer
 *              alone. Stepping back and restarting replay the run silently from its start and send a snapshot,
 *              which replaces the viewer's graph. Each command answers a line of text.
 */

export class Player<E, S> {

  private _state: PlayState = 'paused'

  private _timer: unknown

  private _credit: number = 0

  private _pending: E[] = []

  private _sentAt: number = -Infinity

  constructor(
    private _process: StatefulProcess<E, S>,
    private _projector: Projector<E, S>,
    private _sink: PayloadSink,
    private _deps: PlaybackDeps,
    private _speed: Speed,
    private _name: string,
    private _options: PlayerOptions = {},
  ) {}

  get state(): PlayState { return this._state }

  get speed(): Speed { return this._speed }

  get position(): number { return this._process.stepCount }

  get current(): S { return this._process.state() }

  private _at(): string { return new Date(this._deps.now()).toISOString() }

  private _where(): string { return Number.isFinite(this._process.length) ? `step ${this.position} of ${this._process.length}` : `step ${this.position}` }

  private _steps(count: number): E[] {
    const events: E[] = []
    for (let i = 0; i < count && !finished(this._process); i++) { events.push(...this._process.step()) }
    return events
  }

  private _send(events: E[]): void {
    if (!events.length) { return }
    this._projector.payloads(events, this._process.state(), this._at()).slice(0, PAYLOADS_PER_TICK).forEach((payload) => this._sink(payload))
  }

  private _flush(): void {
    const events = this._pending
    this._pending = []
    this._sentAt = this._deps.now()
    this._send(events)
  }

  private _snapshot(): void {
    this._pending = []
    this._sink(this._projector.snapshot(this._process.state(), this._at()))
  }

  private _stopTimer(): void {
    if (this._timer === undefined) { return }
    this._deps.clearInterval(this._timer)
    this._timer = undefined
  }

  start(): void {
    this._snapshot()
    this.play()
    logger.info({ demo: 'mathematics', player: this._name }, 'player started')
  }

  tick(): void {
    if (this._state !== 'playing') { return }
    // Counted in step-milliseconds, so the credit stays a whole number and a step is never lost to rounding.
    this._credit += this._speed * TICK_MS
    const due = Math.floor(this._credit / 1000)
    this._credit -= due * 1000
    this._pending.push(...this._steps(due))
    if (this._pending.length && (finished(this._process) || this._deps.now() - this._sentAt >= (this._options.batchMs ?? 0))) { this._flush() }
    if (finished(this._process)) {
      this._state = 'paused'
      this._stopTimer()
    }
  }

  play(): string {
    if (finished(this._process)) { return `The run is complete at ${this._where()}. Restart to play it again.` }
    this._state = 'playing'
    if (this._timer === undefined) { this._timer = this._deps.setInterval(() => this.tick(), TICK_MS) }
    return `Playing at ${this._speed} steps a second from ${this._where()}.`
  }

  pause(): string {
    this._state = 'paused'
    this._stopTimer()
    if (this._pending.length) { this._flush() }
    return `Paused at ${this._where()}.`
  }

  step(): string {
    this.pause()
    if (finished(this._process)) { return `The run is complete at ${this._where()}.` }
    this._send(this._steps(1))
    return `Stepped to ${this._where()}.`
  }

  back(): string {
    this.pause()
    if (this.position === 0) { return 'Already at the start.' }
    const target = this.position - 1
    this._process.reset()
    this._steps(target)
    this._snapshot()
    return `Back to ${this._where()}.`
  }

  restart(): string {
    this._process.reset()
    this._credit = 0
    this._snapshot()
    this._state = 'paused'
    return `Restarted. ${this.play()}`
  }

  // Another run of the same kind for this viewer, from its start: the snapshot replaces what the old run drew.
  replace(process: StatefulProcess<E, S>): string {
    this._stopTimer()
    this._process = process
    this._credit = 0
    this._snapshot()
    this._state = 'paused'
    return this.play()
  }

  setSpeed(speed: Speed): string {
    this._speed = speed
    return this._state === 'playing' ? `Playing at ${speed} steps a second.` : `Speed set to ${speed} steps a second; paused at ${this._where()}.`
  }

  close(): void {
    this._stopTimer()
    this._pending = []
    this._state = 'paused'
    logger.info({ demo: 'mathematics', player: this._name, position: this.position }, 'player stopped')
  }
}

/**
 * Players
 *
 * @description Every open player, one per viewer's feed. A feed opened without a subscriber still plays, but no
 *              intent can reach it.
 */

export class Players {

  private _players: Map<string, Player<unknown, unknown>> = new Map()

  private _anonymous: number = 0

  open<E, S>(subscriber: Subscriber | undefined, player: Player<E, S>): Close {
    const key = subscriber ? subscriberKey(subscriber) : `anonymous/${++this._anonymous}`
    this._players.get(key)?.close()
    this._players.set(key, player as Player<unknown, unknown>)
    player.start()
    let closed = false
    return () => {
      if (closed) { return }
      closed = true
      player.close()
      if (this._players.get(key) === player) { this._players.delete(key) }
    }
  }

  get(subscriber: Subscriber | undefined): Player<unknown, unknown> | undefined {
    return subscriber ? this._players.get(subscriberKey(subscriber)) : undefined
  }

  get size(): number { return this._players.size }
}
