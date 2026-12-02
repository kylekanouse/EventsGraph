import { Link, Node } from '../../../../../contract'
import { Divisor, PrimePower, SIZES, Size, bigOmega, divisorCount, factorise, integersFor, kindOf, primeCounts, primeEstimate, ulamCell } from '../domain/integers'

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹'

export const SMALLEST_PRIME_VALUES = ['2', '3', '5', '7', '11+'] as const

const superscript = (n: number): string => String(n).split('').map((digit) => SUPERSCRIPT[Number(digit)]).join('')

export const factorsText = (factors: PrimePower[]): string =>
  factors.map(({ prime, exponent }) => exponent === 1 ? String(prime) : `${prime}${superscript(exponent)}`).join(' · ')

export const smallestPrimeOf = (factors: PrimePower[]): string => {
  const p = factors[0].prime
  return p <= 7 ? String(p) : '11+'
}

const round = (value: number, places: number): number => {
  const unit = Math.pow(10, places)
  return Math.round(value * unit) / unit
}

// primes: π(n), the number of primes up to n.
export const nodeOf = (n: number, N: number, primes: number): Node => {
  const factors = factorise(n)
  const root = Math.sqrt(n)
  const cell = ulamCell(n)
  return {
    id: String(n),
    label: String(n),
    kind: kindOf(factors),
    attrs: {
      factors: factorsText(factors),
      omega: bigOmega(factors),
      distinct: factors.length,
      divisors: divisorCount(factors),
      smallestPrime: smallestPrimeOf(factors),
      spiralR: round(root / Math.sqrt(N), 5),
      spiralTurn: round(360 * (root - Math.floor(root)), 3),
      value: n,
      primes,
      departure: round(primes - primeEstimate(n), 3),
      ulamX: cell.x,
      ulamZ: cell.y,
    },
  }
}

export const linkOf = ({ n, quotient, prime }: Divisor): Link => ({
  source: String(n), target: String(quotient), kind: 'divisor', label: `÷ ${prime}`, attrs: { prime },
})

export interface Graph {
  nodes: Node[]
  links: Link[]
}

const projected: Map<Size, Graph> = new Map()

export const graphFor = (size: Size): Graph => {
  let found = projected.get(size)
  if (!found) {
    const N = SIZES[size], integers = integersFor(size), counts = primeCounts(integers)
    const nodes: Node[] = []
    for (let n = 2; n <= N; n++) { nodes.push(nodeOf(n, N, counts[n])) }
    found = { nodes, links: integers.links.map(linkOf) }
    projected.set(size, found)
  }
  return found
}
