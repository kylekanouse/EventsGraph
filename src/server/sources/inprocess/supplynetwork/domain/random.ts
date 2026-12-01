export interface Random {
  // Uniform in [0, 1).
  next(): number
  between(min: number, max: number): number
  int(min: number, max: number): number
  chance(p: number): boolean
  pick<T>(items: ReadonlyArray<T>): T
  // An index drawn in proportion to the weights; -1 when they sum to nothing.
  weighted(weights: ReadonlyArray<number>): number
}

const hash = (text: string): number => {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) { h = Math.imul(h ^ text.charCodeAt(i), 16777619) }
  return h >>> 0
}

/**
 * seeded
 *
 * @description A mulberry32 generator. Server code cannot import the client's copy, and a demo world must come out
 *              the same for the same seed on every machine.
 */

export const seeded = (seed: number): Random => {
  let state = seed >>> 0
  const next = (): number => {
    state = (state + 0x6D2B79F5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    between: (min, max) => min + next() * (max - min),
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    chance: (p) => next() < p,
    pick: (items) => items[Math.floor(next() * items.length)],
    weighted: (weights) => {
      const total = weights.reduce((sum, w) => sum + Math.max(0, w), 0)
      if (total <= 0) { return -1 }
      let r = next() * total
      for (let i = 0; i < weights.length; i++) {
        r -= Math.max(0, weights[i])
        if (r < 0) { return i }
      }
      return weights.length - 1
    },
  }
}

// An independent stream per concern, so drawing more for one concern leaves the others' draws unchanged.
export const fork = (seed: number, label: string): Random => seeded(hash(`${seed}:${label}`))
