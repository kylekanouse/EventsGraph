import { Activity } from '../../../../../contract'
import { Random } from '../../supplynetwork/domain/random'
import { Integers, Size } from '../domain/integers'

export const TICK_MS: number = 100

// A walk takes one hop every HOP_TICKS ticks, so its particles read as a chain rather than a burst.
export const HOP_TICKS: number = 4

export const BUDGETS: Record<Size, number> = { small: 40, medium: 60, large: 80, xl: 100 }

export const SIEVE_PAUSE_TICKS: number = 100

export const STORY_VALUES = ['walks', 'sieve'] as const

export type StoryId = typeof STORY_VALUES[number]

export const ROUTINE_KINDS: string[] = ['FactorStep', 'SieveCross']

export interface Story {
  take(budget: number, at: string): Activity[]
}

type NextId = () => string

const distinctPrimes = (spf: Int32Array, n: number): number[] => {
  const out: number[] = []
  let rest = n
  while (rest > 1) {
    const p = spf[rest]
    out.push(p)
    while (rest % p === 0) { rest /= p }
  }
  return out
}

export class Walks implements Story {

  private _slots: number[][] = Array.from({ length: HOP_TICKS }, () => [])

  private _tick: number = 0

  private _composites: number[] = []

  constructor(private _integers: Integers, private _random: Random, private _id: NextId) {
    for (let n = 4; n <= _integers.N; n++) { if (_integers.spf[n] !== n) { this._composites.push(n) } }
  }

  private _hop(current: number, at: string): { activity: Activity, next?: number } {
    const spf = this._integers.spf
    if (spf[current] === current) {
      return { activity: { id: this._id(), at, kind: 'PrimeReached', node: String(current), label: `Reached the prime ${current}` } }
    }
    const p = this._random.pick(distinctPrimes(spf, current))
    const next = current / p
    return {
      activity: { id: this._id(), at, kind: 'FactorStep', source: String(current), target: String(next), label: `${current} ÷ ${p} = ${next}`, attrs: { prime: p } },
      next,
    }
  }

  // Walks due this tick fit the budget because each emitted at most once in the same slot HOP_TICKS ago; any that
  // do not fit wait a round.
  take(budget: number, at: string): Activity[] {
    const index = this._tick++ % HOP_TICKS
    const due = this._slots[index]
    const kept: number[] = [], out: Activity[] = []
    due.forEach((current) => {
      if (out.length >= budget) { kept.push(current); return }
      const { activity, next } = this._hop(current, at)
      out.push(activity)
      if (next !== undefined) { kept.push(next) }
    })
    while (out.length < budget && this._composites.length) {
      const { activity, next } = this._hop(this._random.pick(this._composites), at)
      out.push(activity)
      if (next !== undefined) { kept.push(next) }
    }
    this._slots[index] = kept
    return out
  }
}

// Negative entries are primes being sieved by; positive ones the composites they cross out, each once.
export const sieveOrder = (integers: Integers): Int32Array => {
  const { N, spf } = integers
  const order: number[] = []
  for (let p = 2; p * p <= N; p++) {
    if (spf[p] !== p) { continue }
    order.push(-p)
    for (let m = p * p; m <= N; m += p) { if (spf[m] === p) { order.push(m) } }
  }
  return Int32Array.from(order)
}

export class Sieve implements Story {

  private _next: number = 0

  private _paused: number = 0

  constructor(private _integers: Integers, private _order: Int32Array, private _id: NextId) {}

  take(budget: number, at: string): Activity[] {
    if (this._paused > 0) { this._paused--; return [] }
    const out: Activity[] = []
    while (out.length < budget && this._next < this._order.length) {
      const entry = this._order[this._next++]
      if (entry < 0) {
        out.push({ id: this._id(), at, kind: 'SievePrime', node: String(-entry), label: `Sieving out the multiples of ${-entry}` })
      } else {
        const p = this._integers.spf[entry]
        out.push({ id: this._id(), at, kind: 'SieveCross', node: String(entry), label: `${entry} is crossed out as a multiple of ${p}`, attrs: { prime: p } })
      }
    }
    if (this._next >= this._order.length) {
      this._next = 0
      this._paused = SIEVE_PAUSE_TICKS
    }
    return out
  }
}
