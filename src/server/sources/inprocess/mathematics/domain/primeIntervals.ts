export const INTERVALS_LIMIT: number = 10000000

const BLOCK: number = 1000

export interface Interval {
  // From start up to, not including, end.
  start: number
  end: number
  depth: number
}

let sieved: { composite: Uint8Array, prefix: Int32Array } | undefined

// Built once, on first use: a sieve to the limit and the count of primes below each multiple of the block.
const sieve = (): { composite: Uint8Array, prefix: Int32Array } => {
  if (sieved) { return sieved }
  const composite = new Uint8Array(INTERVALS_LIMIT)
  composite[0] = 1
  composite[1] = 1
  for (let p = 2; p * p < INTERVALS_LIMIT; p++) {
    if (composite[p]) { continue }
    for (let m = p * p; m < INTERVALS_LIMIT; m += p) { composite[m] = 1 }
  }
  const prefix = new Int32Array(INTERVALS_LIMIT / BLOCK + 1)
  let count = 0
  for (let n = 0; n < INTERVALS_LIMIT; n++) {
    if (n % BLOCK === 0) { prefix[n / BLOCK] = count }
    if (!composite[n]) { count++ }
  }
  prefix[INTERVALS_LIMIT / BLOCK] = count
  sieved = { composite, prefix }
  return sieved
}

export const isPrimeBelowLimit = (n: number): boolean => n >= 2 && n < INTERVALS_LIMIT && !sieve().composite[n]

// π(n − 1): the primes below n.
const primesBelow = (n: number): number => {
  const { composite, prefix } = sieve()
  const block = Math.floor(n / BLOCK)
  let count = prefix[block]
  for (let m = block * BLOCK; m < n; m++) { if (!composite[m]) { count++ } }
  return count
}

export const primesIn = (interval: Pick<Interval, 'start' | 'end'>): number => primesBelow(interval.end) - primesBelow(interval.start)

/**
 * decades
 *
 * @description The top intervals: 2 up to 10, then each power of ten up to the next, to the limit.
 */

export const decades = (): Interval[] => {
  const out: Interval[] = [{ start: 2, end: 10, depth: 0 }]
  for (let start = 10; start < INTERVALS_LIMIT; start *= 10) { out.push({ start, end: start * 10, depth: 0 }) }
  return out
}

/**
 * childrenOf
 *
 * @description An interval cut into the next power of ten down, or into its numbers once it holds ten or fewer.
 */

export const childrenOf = (interval: Interval): Interval[] | number[] => {
  const width = interval.end - interval.start
  if (width <= 10) { return Array.from({ length: width }, (_v, i) => interval.start + i) }
  let step = Math.pow(10, Math.ceil(Math.log10(width)) - 1)
  if (step >= width) { step /= 10 }
  const out: Interval[] = []
  for (let start = interval.start; start < interval.end; start += step) { out.push({ start, end: Math.min(start + step, interval.end), depth: interval.depth + 1 }) }
  return out
}
