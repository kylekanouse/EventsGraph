import { Process } from './process'

export const MAX_DEPTH: number = 12

export interface Fraction {
  p: number
  q: number
  depth: number
  // The turns from 1/1 that reach it: L for smaller, R for larger.
  path: string
  parent?: Fraction
}

export type SternBrocotEvent = { type: 'LevelAdded', depth: number, fractions: Fraction[] }

export interface SternBrocotState {
  readonly depth: number
  readonly fractions: ReadonlyArray<Fraction>
}

export const fractionId = (f: Pick<Fraction, 'p' | 'q'>): string => `${f.p}/${f.q}`

/**
 * sternBrocot
 *
 * @description The Stern–Brocot tree one level a step, from 1/1. Each fraction's two children are the mediants of it
 *              with the nearest fractions to its left and right ((a + c)/(b + d)), so every positive fraction appears
 *              exactly once, already in lowest terms.
 */

export const sternBrocot = (maxDepth: number): Process<SternBrocotEvent> & { state(): SternBrocotState } => {
  if (!Number.isInteger(maxDepth) || maxDepth < 1 || maxDepth > MAX_DEPTH) { throw new RangeError(`the tree goes from 1 to ${MAX_DEPTH} levels deep`) }
  type Node = Fraction & { left: [number, number], right: [number, number] }
  let fractions: Node[] = [], level: Node[] = [], depth = 0

  const reset = (): void => { fractions = []; level = []; depth = 0 }

  const step = (): SternBrocotEvent[] => {
    if (depth >= maxDepth) { return [] }
    depth++
    const next: Node[] = depth === 1
      ? [{ p: 1, q: 1, depth: 1, path: '', left: [0, 1], right: [1, 0] }]
      : level.flatMap((f): Node[] => [
        { p: f.p + f.left[0], q: f.q + f.left[1], depth, path: `${f.path}L`, parent: f, left: f.left, right: [f.p, f.q] },
        { p: f.p + f.right[0], q: f.q + f.right[1], depth, path: `${f.path}R`, parent: f, left: [f.p, f.q], right: f.right },
      ])
    level = next
    fractions.push(...next)
    return [{ type: 'LevelAdded', depth, fractions: next }]
  }

  return {
    get stepCount() { return depth },
    length: maxDepth,
    step,
    reset,
    state: () => ({ get depth() { return depth }, get fractions() { return fractions } }),
  }
}
