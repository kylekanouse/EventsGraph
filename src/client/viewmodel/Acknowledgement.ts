import { Store, createStore } from './store'

// Provisional until listening tests (sound §10 item 2).
export const REPEAT_MS: number = 10000

export interface Raised {
  // The activity's id: the engine replays its cue by it.
  id: string
  node?: string
  kind: string
  // The occurrence kind whose arrival at the same node acknowledges this one.
  answeredBy?: string
  at: number
  label?: string
}

export interface AcknowledgementState {
  // Unacknowledged major occurrences, newest last.
  waiting: Raised[]
  version: number
}

/**
 * Acknowledgement
 *
 * @description Major occurrences waiting for this viewer (sound §6.2): each is acknowledged by selecting its entity,
 *              by acknowledging it in the event dock, the HUD or the headset panel, or by its pair's recovery arriving
 *              at the same entity. Only the newest waiting one repeats, every REPEAT_MS; the rest are counted and
 *              repeat in turn. Per viewer and for this session only: nothing is merged into the world or shared with
 *              a room.
 */

export default class Acknowledgement {

  readonly store: Store<AcknowledgementState> = createStore<AcknowledgementState>({ waiting: [], version: 0 })

  private _played: Map<string, number> = new Map()

  private _now: () => number

  constructor(now: () => number = Date.now) {
    this._now = now
  }

  get waiting(): ReadonlyArray<Raised> { return this.store.get().waiting }

  isWaiting(id: string): boolean { return this.waiting.some((raised) => raised.id === id) }

  private _set(waiting: Raised[]): void {
    if (waiting.length === this.waiting.length && waiting.every((raised, i) => raised === this.waiting[i])) { return }
    this.store.set({ waiting, version: this.store.get().version + 1 })
  }

  // A major occurrence has just sounded once.
  raise(raised: Omit<Raised, 'at'>): void {
    const at = this._now()
    this._played.set(raised.id, at)
    this._set([...this.waiting.filter((other) => other.id !== raised.id), { ...raised, at }])
  }

  // Any occurrence at a node: a recovery that answers a waiting onset there acknowledges it.
  arrived(kind: string, node: string | undefined): void {
    if (node === undefined) { return }
    this._set(this.waiting.filter((raised) => !(raised.node === node && raised.answeredBy === kind)))
  }

  acknowledge(id: string): void { this._set(this.waiting.filter((raised) => raised.id !== id)) }

  acknowledgeNode(node: string): void { this._set(this.waiting.filter((raised) => raised.node !== node)) }

  acknowledgeAll(): void { this._set([]) }

  // The waiting occurrence to repeat now, if any: the newest, once REPEAT_MS has passed since it last sounded.
  due(): Raised | undefined {
    const newest = this.waiting[this.waiting.length - 1]
    if (!newest) { return undefined }
    const now = this._now(), last = this._played.get(newest.id) ?? -Infinity
    if (now - last < REPEAT_MS) { return undefined }
    this._played.set(newest.id, now)
    return newest
  }

  // An occurrence whose cue can no longer be played, because its node has gone.
  gone(id: string): void { this.acknowledge(id) }

  reset(): void {
    this._played.clear()
    this._set([])
  }
}
