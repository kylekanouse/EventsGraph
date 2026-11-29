import { FeedHealth } from '../../contract'

// The boundary's report, declared here so the session needs no import from source integration.
export interface BoundaryEvent {
  type: 'received' | 'invalid' | 'rateLimited'
  at: number
}

/**
 * FeedHealthCounter
 *
 * @description One feed's payload counts and times, and whether they changed since they were last read.
 */

export default class FeedHealthCounter {

  received        : number    = 0

  applied         : number    = 0

  invalid         : number    = 0

  rateLimited     : number    = 0

  rejected        : number    = 0

  lastPayloadAt   : number | undefined

  sourceAt        : string | undefined

  private _dirty  : boolean   = false

  get dirty(): boolean { return this._dirty }

  boundary(event: BoundaryEvent): void {
    if (event.type === 'received') { this.received++; this.lastPayloadAt = event.at }
    if (event.type === 'invalid') { this.invalid++ }
    if (event.type === 'rateLimited') { this.rateLimited++ }
    this._dirty = true
  }

  outcome(applied: boolean, sourceAt?: string): void {
    if (applied) { this.applied++ } else { this.rejected++ }
    if (applied && sourceAt) { this.sourceAt = sourceAt }
    this._dirty = true
  }

  read(feed: string): FeedHealth {
    this._dirty = false
    return {
      feed,
      received: this.received,
      applied: this.applied,
      invalid: this.invalid,
      rateLimited: this.rateLimited,
      rejected: this.rejected,
      ...(this.lastPayloadAt !== undefined ? { lastPayloadAt: new Date(this.lastPayloadAt).toISOString() } : {}),
      ...(this.sourceAt !== undefined ? { sourceAt: this.sourceAt } : {}),
    }
  }
}
