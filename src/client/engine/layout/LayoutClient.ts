import { runLayoutLoop } from './layoutLoop'
import { AxisConstraint, DEFAULT_LAYOUT_PARAMS, FromLayout, LayoutForces, LayoutParams, LayoutPort, PullTarget, TopologyChange } from './layoutProtocol'

export interface LayoutClientEvents {
  onSettled?: () => void
}

// Runs the layout loop on this thread behind a port pair; for tests, and where workers are unavailable.
export const createInlineLayoutPort = (): LayoutPort => {

  const main: LayoutPort = { postMessage: () => {}, onmessage: null },
        worker: LayoutPort = { postMessage: () => {}, onmessage: null }

  main.postMessage = (message: unknown): void => { queueMicrotask(() => worker.onmessage?.({ data: message })) }
  worker.postMessage = (message: unknown): void => { queueMicrotask(() => main.onmessage?.({ data: message })) }

  runLayoutLoop(worker)

  return main
}

const MAX_FRAME_INTERVAL_MS: number = 200

/**
 * LayoutClient
 *
 * @description Main-thread side of the layout: sends topology, receives position frames, and interpolates between the last two
 */

export default class LayoutClient {

  private _port               : LayoutPort

  private _capacity           : number

  private _previous           : Float32Array

  private _latest             : Float32Array

  private _display            : Float32Array

  private _previousAt         : number                = 0

  private _latestAt           : number                = 0

  private _sentVersion        : number                = 0

  private _frameNo            : number                = 0

  private _displayDirty       : boolean               = true

  private _msPerTick          : number                = 0

  private _events             : LayoutClientEvents

  private _now                : () => number

  constructor(port: LayoutPort, capacity: number, params: LayoutParams = DEFAULT_LAYOUT_PARAMS, events: LayoutClientEvents = {}, now: () => number = () => performance.now()) {

    this._port      = port
    this._capacity  = capacity
    this._events    = events
    this._now       = now
    this._previous  = new Float32Array(capacity * 3)
    this._latest    = new Float32Array(capacity * 3)
    this._display   = new Float32Array(capacity * 3)

    port.onmessage = ({ data }: { data: FromLayout }): void => { this._receive(data) }
    port.postMessage({ type: 'init', capacity, params })
  }

  get frameNo(): number { return this._frameNo }

  get msPerTick(): number { return this._msPerTick }

  // Positions as last drawn; what the pointer picks against.
  get positions(): Float32Array { return this._display }

  private _receive(message: FromLayout): void {

    if (message.type === 'settled') {
      if (message.topologyVersion === this._sentVersion) { this._events.onSettled?.() }
      return
    }

    if (message.topologyVersion !== this._sentVersion || message.positions.length !== this._capacity * 3) {
      this._return(message.positions)
      return
    }

    this._return(this._previous)
    this._previous    = this._latest
    this._previousAt  = this._latestAt
    this._latest      = message.positions
    this._latestAt    = this._now()
    this._frameNo     = message.frameNo
    this._msPerTick   = message.msPerTick
    this._displayDirty = true
  }

  private _return(buffer: Float32Array): void {
    if (buffer.length === this._capacity * 3) {
      this._port.postMessage({ type: 'returnBuffer', buffer }, [buffer.buffer])
    }
  }

  private _resize(capacity: number): void {
    const grow = (from: Float32Array): Float32Array => { const to = new Float32Array(capacity * 3); to.set(from); return to }
    this._previous  = grow(this._previous)
    this._latest    = grow(this._latest)
    this._display   = grow(this._display)
    this._capacity  = capacity
  }

  place(slot: number, x: number, y: number, z: number): void {
    for (const buffer of [this._previous, this._latest, this._display]) {
      buffer[slot * 3] = x; buffer[slot * 3 + 1] = y; buffer[slot * 3 + 2] = z
    }
    this._displayDirty = true
  }

  // Call before place() for slots the change adds, so the buffers are large enough.
  ensureCapacity(capacity: number): void {
    if (capacity > this._capacity) { this._resize(capacity) }
  }

  sendTopology(change: TopologyChange): void {
    this._port.postMessage({ type: 'topology', version: ++this._sentVersion, capacity: this._capacity, change })
  }

  // Constrained axes are shown at their values at once, before the layout's next frame, unless they travel there.
  constrain(slot: number, axes: AxisConstraint, travelMs?: number): void {
    const p = this._display
    if (!travelMs) { this.place(slot, axes.x ?? p[slot * 3], axes.y ?? p[slot * 3 + 1], axes.z ?? p[slot * 3 + 2]) }
    this._port.postMessage({ type: 'constrain', slot, axes, ...(travelMs ? { travelMs } : {}) })
  }

  pull(slot: number, target: PullTarget | undefined): void { this._port.postMessage({ type: 'pull', slot, target }) }

  setForces(forces: LayoutForces): void { this._port.postMessage({ type: 'forces', forces }) }

  // Returns true when the displayed positions changed since the last call.
  sample(highWater: number): boolean {

    if (!this._displayDirty) { return false }

    const interval = Math.min(MAX_FRAME_INTERVAL_MS, Math.max(1, this._latestAt - this._previousAt)),
          t = Math.min(1, (this._now() - this._latestAt) / interval),
          prev = this._previous,
          next = this._latest,
          out = this._display,
          n = Math.min(highWater * 3, out.length)

    for (let i = 0; i < n; i++) { out[i] = prev[i] + (next[i] - prev[i]) * t }

    if (t >= 1) { this._displayDirty = false }

    return true
  }

  dispose(): void {
    this._port.postMessage({ type: 'dispose' })
    this._port.onmessage = null
    ;(this._port as unknown as { terminate?: () => void }).terminate?.()
  }
}
