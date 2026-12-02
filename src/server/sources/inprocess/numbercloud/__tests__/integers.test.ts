import { describe, expect, it } from 'vitest'
import {
  SIZES, SIZE_VALUES, bigOmega, buildIntegers, divisorCount, divisorSum, divisorsOf, factorise, integersFor, isPrime, kindOf, primeCounts, primeEstimate, totient, ulamCell,
} from '../domain/integers'

describe('the integers and their divisors', () => {

  it('builds N = 12 exactly: eleven nodes and nine links, from multiple to divisor', () => {
    const { links } = buildIntegers(12)
    expect(links.map(({ n, quotient }) => `${n}→${quotient}`).sort()).toEqual(['10→2', '10→5', '12→4', '12→6', '4→2', '6→2', '6→3', '8→4', '9→3'])
    const linked = new Set(links.flatMap(({ n, quotient }) => [n, quotient]))
    expect(linked.has(7) || linked.has(11)).toBe(false)
    ;[2, 3, 5, 7, 11].forEach((p) => expect(links.some(({ n }) => n === p)).toBe(false))
  })

  it.each([
    ['small', 4151, 303, 10],
    ['medium', 11069, 669, 12],
    ['large', 23071, 1229, 13],
    ['xl', 47864, 2262, 14],
  ] as const)('matches the reference figures at %s', (size, links, primes, largestOmega) => {
    const integers = integersFor(size)
    const N = SIZES[size]
    expect(integers.N).toBe(N)
    expect(integers.links).toHaveLength(links)
    let counted = 0, omega = 0
    for (let n = 2; n <= N; n++) {
      if (isPrime(n)) { counted++ }
      omega = Math.max(omega, bigOmega(factorise(n)))
    }
    expect(counted).toBe(primes)
    expect(omega).toBe(largestOmega)
    const degree = new Map<number, number>()
    integers.links.forEach(({ n, quotient }) => { degree.set(n, (degree.get(n) ?? 0) + 1); degree.set(quotient, (degree.get(quotient) ?? 0) + 1) })
    expect([...degree.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n]) => n)).toEqual([2, 3, 4])
    if (size === 'xl') { expect(degree.get(2)).toBe(1229) }
  })

  it('links every n only to n/p for a prime p dividing it, and never to 1', () => {
    const { links } = integersFor('xl')
    links.forEach(({ n, quotient, prime }) => {
      expect(isPrime(prime)).toBe(true)
      expect(quotient * prime).toBe(n)
      expect(quotient).toBeGreaterThan(1)
    })
    expect(new Set(links.map(({ n, prime }) => `${n}:${prime}`)).size).toBe(links.length)
  })

  it('memoises the graph per size', () => {
    expect(integersFor('small')).toBe(integersFor('small'))
  })

  it('factorises and counts divisors, their sum and the totient', () => {
    const facts = (n: number) => {
      const f = factorise(n)
      return { factors: f.map(({ prime, exponent }) => [prime, exponent]), omega: bigOmega(f), tau: divisorCount(f), sigma: divisorSum(f), phi: totient(f), kind: kindOf(f) }
    }
    expect(facts(360)).toEqual({ factors: [[2, 3], [3, 2], [5, 1]], omega: 6, tau: 24, sigma: 1170, phi: 96, kind: 'Composite' })
    expect(facts(5040)).toEqual({ factors: [[2, 4], [3, 2], [5, 1], [7, 1]], omega: 8, tau: 60, sigma: 19344, phi: 1152, kind: 'Composite' })
    expect(facts(15120)).toEqual({ factors: [[2, 4], [3, 3], [5, 1], [7, 1]], omega: 9, tau: 80, sigma: 59520, phi: 3456, kind: 'Composite' })
    expect(facts(9973)).toEqual({ factors: [[9973, 1]], omega: 1, tau: 2, sigma: 9974, phi: 9972, kind: 'Prime' })
    expect(facts(16384)).toEqual({ factors: [[2, 14]], omega: 14, tau: 15, sigma: 32767, phi: 8192, kind: 'PrimePower' })
    expect(divisorsOf(12)).toEqual([1, 2, 3, 4, 6, 12])
    expect(divisorsOf(5040)).toHaveLength(60)
  })

  it('finds 80 as the largest divisor count up to 20,000, at 15,120 and 18,480', () => {
    let best = 0, at: number[] = []
    for (let n = 2; n <= SIZES.xl; n++) {
      const tau = divisorCount(factorise(n))
      if (tau > best) { best = tau; at = [n] } else if (tau === best) { at.push(n) }
    }
    expect(best).toBe(80)
    expect(at).toEqual([15120, 18480])
  })

  it('counts the primes up to each n: 4 to 10, 25 to 100, 168 to 1,000, 1,229 to 10,000', () => {
    const counts = primeCounts(integersFor('xl'))
    expect([counts[2], counts[10], counts[100], counts[1000], counts[10000], counts[20000]]).toEqual([1, 4, 25, 168, 1229, 2262])
    expect(primeCounts(integersFor('xl'))).toBe(counts)
    expect(primeEstimate(10000)).toBeCloseTo(1085.736, 3)
  })

  it('walks the Ulam spiral anticlockwise from 1 at the origin, each ring ending on an odd square', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => { const { x, y } = ulamCell(n); return [x, y] })).toEqual([[0, 0], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1], [2, -1]])
    ;[1, 2, 3, 70].forEach((k) => expect(ulamCell((2 * k + 1) ** 2)).toEqual({ x: k, y: -k }))
    const seen = new Set<string>()
    for (let n = 1; n <= 10000; n++) {
      const { x, y } = ulamCell(n), next = ulamCell(n + 1)
      expect(Math.abs(next.x - x) + Math.abs(next.y - y)).toBe(1)
      seen.add(`${x},${y}`)
    }
    expect(seen.size).toBe(10000)
  })

  it('lists the sizes in order', () => {
    expect(SIZE_VALUES.map((size) => SIZES[size])).toEqual([2000, 5000, 10000, 20000])
  })
})
