import { buildIntegers } from '../../numbercloud/domain/integers'
import { Process } from './process'

export const MIN_SIEVE: number = 10

export const MAX_SIEVE: number = 2000

export type SieveStatus = 'unsieved' | 'prime' | 'crossed'

export type SieveEvent =
  | { type: 'SievingBy', prime: number }
  | { type: 'CrossedOut', n: number, by: number }
  // Every number still standing is prime: none has a factor up to √N.
  | { type: 'Finished', primes: number[], last: number }

export interface SieveState {
  readonly N: number
  status(n: number): SieveStatus
  // The prime that crossed n out: its smallest prime factor.
  crossedBy(n: number): number | undefined
}

/**
 * sieve
 *
 * @description The sieve of Eratosthenes over 2..N, one step at a time: each prime up to √N in turn, then each
 *              composite it is the smallest factor of, crossed out once, from its square up; a last step names every
 *              number left standing a prime.
 */

export const sieve = (N: number): Process<SieveEvent> & { state(): SieveState } => {
  if (!Number.isInteger(N) || N < MIN_SIEVE || N > MAX_SIEVE) { throw new RangeError(`the sieve runs over 2 to N, for N from ${MIN_SIEVE} to ${MAX_SIEVE}`) }
  const { spf } = buildIntegers(N)
  const order: SieveEvent[] = []
  for (let p = 2; p * p <= N; p++) {
    if (spf[p] !== p) { continue }
    order.push({ type: 'SievingBy', prime: p })
    for (let m = p * p; m <= N; m += p) { if (spf[m] === p) { order.push({ type: 'CrossedOut', n: m, by: p }) } }
  }
  const length = order.length + 1
  let steps = 0
  let status: SieveStatus[] = []

  const reset = (): void => {
    steps = 0
    status = Array.from({ length: N + 1 }, (): SieveStatus => 'unsieved')
  }

  const step = (): SieveEvent[] => {
    if (steps >= length) { return [] }
    if (steps < order.length) {
      const event = order[steps++]
      if (event.type === 'SievingBy') { status[event.prime] = 'prime' }
      if (event.type === 'CrossedOut') { status[event.n] = 'crossed' }
      return [event]
    }
    steps++
    const primes: number[] = []
    for (let n = 2; n <= N; n++) {
      if (status[n] === 'unsieved') { status[n] = 'prime'; primes.push(n) }
    }
    const sievedBy = order.filter((e): e is Extract<SieveEvent, { type: 'SievingBy' }> => e.type === 'SievingBy')
    return [{ type: 'Finished', primes, last: sievedBy[sievedBy.length - 1].prime }]
  }

  reset()
  return {
    get stepCount() { return steps },
    length,
    step,
    reset,
    state: () => ({ N, status: (n) => status[n], crossedBy: (n) => status[n] === 'crossed' ? spf[n] : undefined }),
  }
}
