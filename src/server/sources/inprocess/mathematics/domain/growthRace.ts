import { Exact, exact } from './exact'
import { Process } from './process'

export const GROWTH_FUNCTIONS = ['linear', 'linearithmic', 'quadratic', 'exponential', 'factorial'] as const

export type GrowthFunction = typeof GROWTH_FUNCTIONS[number]

export const MAX_N: number = 100

// n log₂ n is 0 at n = 1, which no log axis can place, so every race starts at 2.
export const FIRST_N: number = 2

export interface GrowthValue {
  readonly log10: number
  // A whole number held exactly; n log₂ n is not one.
  readonly exact?: Exact
  // For comparing values that a double can still tell apart.
  readonly approx: number
}

export type GrowthRaceEvent =
  | { type: 'Advanced', fn: GrowthFunction, n: number, value: GrowthValue }
  | { type: 'Overtook', fn: GrowthFunction, other: GrowthFunction, n: number, value: GrowthValue, otherValue: GrowthValue }

export interface GrowthRaceState {
  readonly upTo: number
  // The largest n reached; FIRST_N − 1 before the first step.
  readonly n: number
  value(fn: GrowthFunction, n: number): GrowthValue
}

const whole = (value: bigint): GrowthValue => {
  const e = exact(value)
  return { log10: e.log10, exact: e, approx: e.digits <= 300 ? Number(value) : Infinity }
}

const factorials: bigint[] = [1n]

const factorial = (n: number): bigint => {
  for (let k = factorials.length; k <= n; k++) { factorials.push(factorials[k - 1] * BigInt(k)) }
  return factorials[n]
}

/**
 * growthValue
 *
 * @description f(n) for one of the race's functions: n, n log₂ n, n², 2ⁿ and n!, exact where it is a whole number.
 */

export const growthValue = (fn: GrowthFunction, n: number): GrowthValue => {
  switch (fn) {
    case 'linear': return whole(BigInt(n))
    case 'linearithmic': { const v = n * Math.log2(n); return { log10: Math.log10(v), approx: v } }
    case 'quadratic': return whole(BigInt(n) * BigInt(n))
    case 'exponential': return whole(1n << BigInt(n))
    case 'factorial': return whole(factorial(n))
  }
}

// Exactly where both are whole numbers; by doubles where they still differ; by size otherwise.
export const compareGrowth = (a: GrowthValue, b: GrowthValue): number => {
  if (a.exact && b.exact) { return a.exact.value === b.exact.value ? 0 : a.exact.value > b.exact.value ? 1 : -1 }
  if (Number.isFinite(a.approx) && Number.isFinite(b.approx)) { return Math.sign(a.approx - b.approx) }
  return Math.sign(a.log10 - b.log10)
}

/**
 * growthRace
 *
 * @description n climbs from 2 to `upTo`, one step at a time, with each function's value at n. A function overtakes
 *              another at n when it is above it there and was not above it at n − 1.
 */

export const growthRace = (upTo: number): Process<GrowthRaceEvent> & { state(): GrowthRaceState } => {
  if (!Number.isInteger(upTo) || upTo < FIRST_N + 1 || upTo > MAX_N) { throw new RangeError(`the race runs to a whole number from ${FIRST_N + 1} to ${MAX_N}`) }
  const cache = new Map<string, GrowthValue>()
  const value = (fn: GrowthFunction, n: number): GrowthValue => {
    const key = `${fn}:${n}`
    let found = cache.get(key)
    if (!found) { found = growthValue(fn, n); cache.set(key, found) }
    return found
  }
  let n = FIRST_N - 1
  return {
    get stepCount() { return n - FIRST_N + 1 },
    length: upTo - FIRST_N + 1,
    step: () => {
      if (n >= upTo) { return [] }
      n++
      const events: GrowthRaceEvent[] = GROWTH_FUNCTIONS.map((fn) => ({ type: 'Advanced', fn, n, value: value(fn, n) }))
      if (n > FIRST_N) {
        GROWTH_FUNCTIONS.forEach((fn) => GROWTH_FUNCTIONS.forEach((other) => {
          if (fn === other) { return }
          if (compareGrowth(value(fn, n), value(other, n)) > 0 && compareGrowth(value(fn, n - 1), value(other, n - 1)) <= 0) {
            events.push({ type: 'Overtook', fn, other, n, value: value(fn, n), otherValue: value(other, n) })
          }
        }))
      }
      return events
    },
    reset: () => { n = FIRST_N - 1 },
    state: () => ({ upTo, get n() { return n }, value }),
  }
}
