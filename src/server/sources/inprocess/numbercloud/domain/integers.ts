export const SIZE_VALUES = ['small', 'medium', 'large', 'xl'] as const

export type Size = typeof SIZE_VALUES[number]

export const SIZES: Record<Size, number> = { small: 2000, medium: 5000, large: 10000, xl: 20000 }

export const LARGEST: number = SIZES.xl

export interface PrimePower {
  prime: number
  exponent: number
}

export interface Divisor {
  n: number
  quotient: number
  prime: number
}

export interface Integers {
  N: number
  // 0 at indices 0 and 1.
  spf: Int32Array
  links: Divisor[]
}

export const smallestPrimeFactors = (n: number): Int32Array => {
  const spf = new Int32Array(n + 1)
  for (let i = 2; i <= n; i++) {
    if (spf[i] !== 0) { continue }
    for (let j = i; j <= n; j += i) {
      if (spf[j] === 0) { spf[j] = i }
    }
  }
  return spf
}

const LARGEST_SPF: Int32Array = smallestPrimeFactors(LARGEST)

const spfOf = (n: number): number => {
  if (n <= LARGEST) { return LARGEST_SPF[n] }
  for (let p = 2; p * p <= n; p++) { if (n % p === 0) { return p } }
  return n
}

export const factorise = (n: number): PrimePower[] => {
  const out: PrimePower[] = []
  let rest = n
  while (rest > 1) {
    const p = spfOf(rest)
    let exponent = 0
    while (rest % p === 0) { rest /= p; exponent++ }
    out.push({ prime: p, exponent })
  }
  return out
}

export const isPrime = (n: number): boolean => n >= 2 && spfOf(n) === n

export const bigOmega = (factors: PrimePower[]): number => factors.reduce((sum, f) => sum + f.exponent, 0)

export const divisorCount = (factors: PrimePower[]): number => factors.reduce((product, f) => product * (f.exponent + 1), 1)

export const divisorSum = (factors: PrimePower[]): number =>
  factors.reduce((product, { prime, exponent }) => product * (Math.pow(prime, exponent + 1) - 1) / (prime - 1), 1)

export const totient = (factors: PrimePower[]): number =>
  factors.reduce((product, { prime, exponent }) => product * (prime - 1) * Math.pow(prime, exponent - 1), 1)

export const divisorsOf = (n: number): number[] => {
  let divisors = [1]
  factorise(n).forEach(({ prime, exponent }) => {
    const next: number[] = []
    divisors.forEach((d) => { for (let e = 0, m = d; e <= exponent; e++, m *= prime) { next.push(m) } })
    divisors = next
  })
  return divisors.sort((a, b) => a - b)
}

export type IntegerKind = 'Prime' | 'PrimePower' | 'Composite'

export const kindOf = (factors: PrimePower[]): IntegerKind => {
  if (factors.length === 1) { return factors[0].exponent === 1 ? 'Prime' : 'PrimePower' }
  return 'Composite'
}

// Links run from the multiple to the divisor, so a walk down a chain of divisions follows link direction.
export const buildIntegers = (N: number): Integers => {
  const spf = N <= LARGEST ? LARGEST_SPF.subarray(0, N + 1) : smallestPrimeFactors(N)
  const links: Divisor[] = []
  for (let n = 2; n <= N; n++) {
    let rest = n
    while (rest > 1) {
      const p = spf[rest]
      while (rest % p === 0) { rest /= p }
      if (n !== p) { links.push({ n, quotient: n / p, prime: p }) }
    }
  }
  return { N, spf, links }
}

const counted: Map<number, Int32Array> = new Map()

/**
 * primeCounts
 *
 * @description π(n), the number of primes up to n, for every n up to N; memoised per N.
 */

export const primeCounts = (integers: Integers): Int32Array => {
  let found = counted.get(integers.N)
  if (!found) {
    found = new Int32Array(integers.N + 1)
    for (let n = 2; n <= integers.N; n++) { found[n] = found[n - 1] + (integers.spf[n] === n ? 1 : 0) }
    counted.set(integers.N, found)
  }
  return found
}

// The prime number theorem's first estimate of π(n).
export const primeEstimate = (n: number): number => n / Math.log(n)

export interface SpiralCell {
  x: number
  y: number
}

/**
 * ulamCell
 *
 * @description Where n sits on the Ulam spiral: 1 at the origin, 2 to its right, then anticlockwise in square rings,
 *              so ring k ends at (2k + 1)² in its lower right corner.
 */

export const ulamCell = (n: number): SpiralCell => {
  if (n <= 1) { return { x: 0, y: 0 } }
  const k = Math.ceil((Math.sqrt(n) - 1) / 2)
  const side = 2 * k
  let corner = (side + 1) * (side + 1)
  if (n >= corner - side) { return { x: k - (corner - n), y: -k } }
  corner -= side
  if (n >= corner - side) { return { x: -k, y: -k + (corner - n) } }
  corner -= side
  if (n >= corner - side) { return { x: -k + (corner - n), y: k } }
  return { x: k, y: k - (corner - n - side) }
}

const built: Map<number, Integers> = new Map()

export const integersFor = (size: Size): Integers => {
  const N = SIZES[size]
  let found = built.get(N)
  if (!found) {
    found = buildIntegers(N)
    built.set(N, found)
  }
  return found
}
