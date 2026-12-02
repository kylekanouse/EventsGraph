import { Activity, Link, Node, Payload } from '../../../../../../contract'
import { factorise, kindOf } from '../../../numbercloud/domain/integers'
import { factorsText, smallestPrimeOf } from '../../../numbercloud/adapter/project'
import { SieveEvent, SieveState } from '../../domain/sieve'
import { Projector } from '../../playback/Player'

export const COLUMNS: number = 10

const round = (value: number): number => Math.round(value * 100000) / 100000

// The sieve's own types, so its numbers take nothing from the number cloud's types: not their fields, not the number
// line those earn.
const SIEVED = { Prime: 'SievedPrime', PrimePower: 'SievedPrimePower', Composite: 'SievedComposite' } as const

const kindAt = (state: SieveState, n: number): string => {
  const status = state.status(n)
  if (status === 'unsieved') { return 'Unsieved' }
  return status === 'prime' ? SIEVED.Prime : SIEVED[kindOf(factorise(n))]
}

// What the sieve has not yet shown is not sent: an unsieved number carries no factors.
export const numberOf = (state: SieveState, n: number): Node => {
  const rows = Math.ceil(state.N / COLUMNS)
  const status = state.status(n), factors = factorise(n), by = state.crossedBy(n)
  return {
    id: String(n), label: String(n), kind: kindAt(state, n),
    attrs: {
      value: n,
      column: (n - 1) % COLUMNS,
      down: round(Math.floor((n - 1) / COLUMNS) / Math.max(1, rows - 1)),
      ...(status === 'unsieved' ? {} : { factors: factorsText(factors) }),
      ...(by !== undefined ? { crossedBy: by, smallestPrime: smallestPrimeOf(factors) } : {}),
    },
  }
}

const crossing = (n: number, by: number): Link => ({ source: String(n), target: String(by), kind: 'crossedOutBy' })

/**
 * sieveProjector
 *
 * @description The numbers 2..N in rows of ten, each shown as not yet sieved, prime, or crossed out and linked to
 *              the prime that crossed it out. Each step is a delta changing the numbers it touched, and an activity.
 */

export const sieveProjector = (): Projector<SieveEvent, SieveState> => {
  let count = 0
  const id = (): string => `s${++count}`
  return {
    snapshot: (state, at) => {
      const nodes: Node[] = [], links: Link[] = []
      for (let n = 2; n <= state.N; n++) {
        nodes.push(numberOf(state, n))
        const by = state.crossedBy(n)
        if (by !== undefined) { links.push(crossing(n, by)) }
      }
      return { type: 'snapshot', at, graph: { nodes, links } }
    },
    payloads: (events, state, at) => {
      const touched = new Set<number>(), links: Link[] = [], milestones: Activity[] = [], routine: Activity[] = []
      events.forEach((event) => {
        if (event.type === 'SievingBy') {
          touched.add(event.prime)
          milestones.push({ id: id(), at, kind: 'SievingBy', node: String(event.prime), label: `${event.prime} is prime: nothing smaller crossed it out. Now crossing out its multiples from ${event.prime * event.prime}` })
        } else if (event.type === 'CrossedOut') {
          touched.add(event.n)
          links.push(crossing(event.n, event.by))
          routine.push({ id: id(), at, kind: 'CrossedOut', source: String(event.n), target: String(event.by), label: `${event.n} is crossed out: ${event.by} × ${event.n / event.by}` })
        } else {
          event.primes.forEach((n) => touched.add(n))
          milestones.push({ id: id(), at, kind: 'SieveFinished', node: String(event.last), label: `Every number left is prime: one with a factor would have a factor no larger than √${state.N}, and every prime up to ${event.last} has crossed out its multiples` })
        }
      })
      const delta: Payload[] = touched.size ? [{ type: 'delta', at, delta: { upsertNodes: [...touched].sort((a, b) => a - b).map((n) => numberOf(state, n)), ...(links.length ? { upsertLinks: links } : {}) } }] : []
      return [...delta, ...milestones.map((activity): Payload => ({ type: 'activity', activity })), ...routine.map((activity): Payload => ({ type: 'activity', activity }))]
    },
  }
}
