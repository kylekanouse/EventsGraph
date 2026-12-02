import { Process } from './process'

export const MAX_RESIDUES: number = 500

export type ModularMapEvent =
  | { type: 'ChordDrawn', from: number, to: number }
  | { type: 'FixedPoint', residue: number }
  | { type: 'Completed', n: number, m: number }

export interface ModularMapState {
  readonly n: number
  readonly m: number
  // Chords are drawn in order of residue: those below `drawn` are on the circle.
  readonly drawn: number
  image(k: number): number
  preimages(k: number): number
  isFixed(k: number): boolean
}

/**
 * modularMap
 *
 * @description The residues 0..n − 1 with k sent to m·k mod n, drawn as chords one residue a step. A fixed point,
 *              where m·k ≡ k, has no chord. The last step also completes the figure.
 */

export const modularMap = (n: number, m: number): Process<ModularMapEvent> & { state(): ModularMapState } => {
  if (!Number.isInteger(n) || !Number.isInteger(m) || n < 3 || n > MAX_RESIDUES || m < 2 || m >= n) {
    throw new RangeError(`the multiplier must be a whole number from 2 to n − 1, and n from 3 to ${MAX_RESIDUES}`)
  }
  const images = Int32Array.from({ length: n }, (_v, k) => (m * k) % n)
  const counts = new Int32Array(n)
  images.forEach((image, k) => { if (image !== k) { counts[image]++ } })
  let drawn = 0
  const state: ModularMapState = {
    n, m,
    get drawn() { return drawn },
    image: (k) => images[k],
    preimages: (k) => counts[k],
    isFixed: (k) => images[k] === k,
  }
  return {
    get stepCount() { return drawn },
    length: n,
    step: () => {
      if (drawn >= n) { return [] }
      const k = drawn++
      const event: ModularMapEvent = images[k] === k ? { type: 'FixedPoint', residue: k } : { type: 'ChordDrawn', from: k, to: images[k] }
      return drawn === n ? [event, { type: 'Completed', n, m }] : [event]
    },
    reset: () => { drawn = 0 },
    state: () => state,
  }
}
