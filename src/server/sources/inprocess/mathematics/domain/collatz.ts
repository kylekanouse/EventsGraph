import { Process } from './process'

export const MAX_STARTS: number = 1000

export const collatzNext = (n: number): number => n % 2 === 0 ? n / 2 : 3 * n + 1

export type CollatzEvent = { type: 'TrajectoryAdded', start: number, added: number[], path: number[] }

export interface CollatzState {
  readonly starts: number
  // Every value reached so far, each with the steps from it to 1 and the largest value on its way there.
  readonly values: ReadonlyMap<number, { steps: number, peak: number }>
}

/**
 * collatz
 *
 * @description The Collatz map n → n/2 for even n, 3n + 1 for odd, followed from each start 1, 2, 3 … in turn, one
 *              start a step, until it reaches a value already seen. Every start followed here reaches 1; that every
 *              start does is the Collatz conjecture, which is unproved.
 */

export const collatz = (maxStart: number): Process<CollatzEvent> & { state(): CollatzState } => {
  if (!Number.isInteger(maxStart) || maxStart < 2 || maxStart > MAX_STARTS) { throw new RangeError(`the starts run from 1 to between 2 and ${MAX_STARTS}`) }
  let values = new Map<number, { steps: number, peak: number }>(), start = 0

  const step = (): CollatzEvent[] => {
    if (start >= maxStart) { return [] }
    start++
    const path: number[] = []
    let n = start
    while (!values.has(n) && n !== 1) { path.push(n); n = collatzNext(n) }
    if (n === 1 && !values.has(1)) { values.set(1, { steps: 0, peak: 1 }) }
    const added: number[] = n === 1 && start === 1 ? [1] : []
    let after = values.get(n) as { steps: number, peak: number }
    for (let i = path.length - 1; i >= 0; i--) {
      after = { steps: after.steps + 1, peak: Math.max(after.peak, path[i]) }
      values.set(path[i], after)
      added.unshift(path[i])
    }
    return [{ type: 'TrajectoryAdded', start, added, path: [...path, n] }]
  }

  return {
    get stepCount() { return start },
    length: maxStart,
    step,
    reset: () => { values = new Map(); start = 0 },
    state: () => ({ get starts() { return start }, get values() { return values } }),
  }
}
