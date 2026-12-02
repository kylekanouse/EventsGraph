import { Process } from './process'

export const MAX_PASCAL_ROWS: number = 128

export const MAX_MODULUS: number = 7

export type PascalEvent = { type: 'RowAdded', row: number }

export interface PascalState {
  readonly rows: number
  readonly m: number
  // C(n, k), exact.
  entry(n: number, k: number): bigint
}

/**
 * pascal
 *
 * @description Pascal's triangle one row a step, from row 0, held exactly: each entry is the sum of the two above
 *              it, so C(n, k) = C(n − 1, k − 1) + C(n − 1, k). Its residues mod m are read from the exact entries.
 */

export const pascal = (rows: number, m: number): Process<PascalEvent> & { state(): PascalState } => {
  if (!Number.isInteger(rows) || rows < 2 || rows > MAX_PASCAL_ROWS) { throw new RangeError(`the triangle has from 2 to ${MAX_PASCAL_ROWS} rows`) }
  if (!Number.isInteger(m) || m < 2 || m > MAX_MODULUS) { throw new RangeError(`the modulus is from 2 to ${MAX_MODULUS}`) }
  let triangle: bigint[][] = []

  const step = (): PascalEvent[] => {
    if (triangle.length >= rows) { return [] }
    const n = triangle.length, above = triangle[n - 1]
    triangle.push(Array.from({ length: n + 1 }, (_v, k) => k === 0 || k === n ? 1n : above[k - 1] + above[k]))
    return [{ type: 'RowAdded', row: n }]
  }

  return {
    get stepCount() { return triangle.length },
    length: rows,
    step,
    reset: () => { triangle = [] },
    state: () => ({ get rows() { return triangle.length }, m, entry: (n, k) => triangle[n][k] }),
  }
}
