import { ActionResult } from '../../../../../contract'
import { LARGEST, bigOmega, divisorCount, divisorSum, divisorsOf, factorise, integersFor, kindOf, primeCounts, primeEstimate, totient, ulamCell } from '../domain/integers'
import { factorsText } from './project'

const KIND_LABEL = { Prime: 'Prime', PrimePower: 'Prime power', Composite: 'Composite number' } as const

const LISTED_DIVISORS: number = 24

const ENDS: number = 6

// The broker turns a thrown error into a failed answer with this text.
const refuse = (text: string): never => { throw new Error(text) }

const listed = (divisors: number[]): string => divisors.length <= LISTED_DIVISORS
  ? divisors.join(', ')
  : `${divisors.slice(0, ENDS).join(', ')}, …, ${divisors.slice(-ENDS).join(', ')}`

const abundance = (n: number, sigma: number): string => {
  const proper = sigma - n
  if (proper === n) { return 'Perfect: its proper divisors add up to it' }
  return proper > n ? `Abundant: its proper divisors add up to ${proper}, more than it` : `Deficient: its proper divisors add up to ${proper}, less than it`
}

// Everything about a number follows from the number, so this needs no open feed.
export const factor = (id: string | undefined): ActionResult => {
  const n = id !== undefined && /^\d+$/.test(id) ? Number(id) : NaN
  if (!Number.isInteger(n) || n < 2 || n > LARGEST) { return refuse(`Factor is answered for the integers from 2 to ${LARGEST.toLocaleString('en-GB')}.`) }
  const factors = factorise(n)
  const divisors = divisorsOf(n)
  const sigma = divisorSum(factors)
  const omega = bigOmega(factors)
  const below = factors.filter(({ prime }) => prime !== n).map(({ prime }) => `${n / prime} (÷ ${prime})`)
  const primes = primeCounts(integersFor('xl'))[n], estimate = primeEstimate(n), cell = ulamCell(n)
  return {
    type: 'details',
    details: {
      sections: [
        { title: 'Number', fields: [
          { label: 'Number', value: n },
          { label: 'Factorisation', value: factorsText(factors) },
          { label: 'Prime factors (with repeats)', value: omega },
          { label: 'Distinct prime factors', value: factors.length },
          { label: 'Kind', value: KIND_LABEL[kindOf(factors)] },
        ] },
        { title: 'Divisors', fields: [
          { label: 'Divisor count', value: divisorCount(factors) },
          { label: divisors.length <= LISTED_DIVISORS ? 'Divisors' : `First and last ${ENDS} divisors`, value: listed(divisors) },
          { label: 'Sum of divisors', value: sigma },
          { label: 'Abundance', value: abundance(n, sigma) },
          { label: 'Totient (numbers up to it sharing no factor with it)', value: totient(factors) },
        ] },
        { title: 'Primes up to it', fields: [
          { label: 'Primes up to it', value: primes },
          { label: 'Estimate n / ln n', value: Math.round(estimate * 10) / 10 },
          { label: 'Departure from the estimate', value: Math.round((primes - estimate) * 10) / 10 },
        ] },
        { title: 'In this graph', fields: [
          { label: 'Links down to', value: below.length ? below.join(', ') : 'nothing: a prime is the floor' },
          { label: 'Level', value: omega === 1 ? '1 (primes)' : String(omega) },
          { label: 'Ulam spiral cell', value: `column ${cell.x}, row ${cell.y}` },
        ] },
      ],
    },
  }
}
