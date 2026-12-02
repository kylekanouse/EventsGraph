import { Random, fork } from '../../supplynetwork/domain/random'
import { Process } from './process'

export const MIN_ROWS: number = 2

export const MAX_ROWS: number = 20

export const MAX_BALLS: number = 10000

export type GaltonEvent =
  | { type: 'BallBounced', ball: number, row: number, from: number, to: number }
  | { type: 'BallLanded', ball: number, bin: number, height: number, from: number }

export interface GaltonState {
  readonly rows: number
  readonly balls: number
  readonly dropped: number
  count(bin: number): number
  // Each dropped ball's bin and its place in that bin's stack, counted from 0.
  ball(i: number): { bin: number, height: number }
  // How many of all `balls` a bin is expected to hold: balls × C(rows, bin) / 2^rows.
  expected(bin: number): number
  // How many of the balls dropped so far it is expected to hold.
  expectedSoFar(bin: number): number
  // The chance a ball lands in a bin: C(rows, bin) / 2^rows.
  chance(bin: number): number
}

/**
 * binomial
 *
 * @description C(n, k), exact for every n a Galton board here has.
 */

export const binomial = (n: number, k: number): number => {
  if (k < 0 || k > n) { return 0 }
  let out = 1
  for (let i = 1; i <= Math.min(k, n - k); i++) { out = out * (n - i + 1) / i }
  return Math.round(out)
}

/**
 * galtonBoard
 *
 * @description `rows` rows of pegs, r + 1 at row r, over rows + 1 bins. One ball a step falls from the top peg,
 *              going left or right at each peg with chance ½, and lands in the bin its rights count.
 */

export const galtonBoard = (rows: number, balls: number, seed: number): Process<GaltonEvent> & { state(): GaltonState } => {
  if (!Number.isInteger(rows) || rows < MIN_ROWS || rows > MAX_ROWS) { throw new RangeError(`a Galton board has from ${MIN_ROWS} to ${MAX_ROWS} rows`) }
  if (!Number.isInteger(balls) || balls < 1 || balls > MAX_BALLS) { throw new RangeError(`a Galton board drops from 1 to ${MAX_BALLS} balls`) }
  const chances = Array.from({ length: rows + 1 }, (_v, k) => binomial(rows, k) / Math.pow(2, rows))
  let random: Random
  let counts: Int32Array
  let landed: Array<{ bin: number, height: number }>

  const reset = (): void => {
    random = fork(seed, `galton:${rows}`)
    counts = new Int32Array(rows + 1)
    landed = []
  }

  const step = (): GaltonEvent[] => {
    if (landed.length >= balls) { return [] }
    const ball = landed.length
    const events: GaltonEvent[] = []
    let at = 0
    for (let row = 0; row < rows; row++) {
      const to = at + (random.chance(0.5) ? 1 : 0)
      if (row < rows - 1) { events.push({ type: 'BallBounced', ball, row, from: at, to }) }
      if (row === rows - 1) {
        const height = counts[to]++
        landed.push({ bin: to, height })
        events.push({ type: 'BallLanded', ball, bin: to, height, from: at })
      }
      at = to
    }
    return events
  }

  reset()
  return {
    get stepCount() { return landed.length },
    length: balls,
    step,
    reset,
    state: () => ({
      rows, balls,
      get dropped() { return landed.length },
      count: (bin) => counts[bin],
      ball: (i) => landed[i],
      expected: (bin) => balls * chances[bin],
      expectedSoFar: (bin) => landed.length * chances[bin],
      chance: (bin) => chances[bin],
    }),
  }
}
