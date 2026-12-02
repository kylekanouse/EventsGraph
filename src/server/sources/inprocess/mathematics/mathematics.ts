import { OracleAdapter } from '../../OracleAdapter'
import { defineOracle } from '../defineOracle'
import { galtonContext } from './galton/context'
import { growthRaceContext } from './growthrace/context'
import { PlaybackDeps, Players } from './playback/Player'
import { randomGraphContext } from './randomgraph/context'
import { sieveContext } from './sieve/context'
import { primeIntervalsContext } from './intervals/context'
import { sternBrocotContext } from './sternbrocot/context'
import { pascalContext } from './pascal/context'
import { collatzContext } from './collatz/context'
import { timesTables } from './timestables/context'

export const DESCRIPTION: string = 'Mathematics, not measurements, generated in Events Graph from each context\'s params. Every viewer gets '
  + 'their own run of each process, which plays as it opens; play, pause, step, back, restart and speed are scene intents. '
  + 'Times tables on a circle: the residues mod n around a circle, each joined to m times itself, so the chords\' envelope '
  + 'is an epicycloid with m − 1 cusps (a cardioid for m = 2, a nephroid for 3). '
  + 'Growth race: n, n log₂ n, n², 2ⁿ and n! as n climbs to 100, each placed by its power of ten and held exactly. '
  + 'Random graph: edges added at random (Erdős–Rényi), by preferential attachment (Barabási–Albert) or as shortcuts across a ring '
  + '(Newman–Watts); in the uniform model one component holds most vertices soon after the edges pass half the vertices. '
  + 'Galton board: balls fall left or right at each peg with chance ½ and stack in their bins, closing in on the binomial counts, '
  + 'which are drawn as their own Expected bodies: theory, not balls. '
  + 'Sieve of Eratosthenes: each prime up to the square root of N crosses out the multiples it is the smallest factor of; what is left is prime. '
  + 'Prime intervals: the primes below ten million counted in intervals that each viewer expands and collapses. '
  + 'Stern–Brocot tree: every positive fraction exactly once, as mediants, over a log number line. '
  + 'Pascal\'s triangle mod m: exact entries, coloured by remainder. '
  + 'Collatz tree: the starts followed all reach 1; that every start does is the Collatz conjecture, which is unproved.'

/**
 * createMathematics
 *
 * @description The mathematics oracle: one context per structure, each a pure domain model run by a player per
 *              viewer and projected to the contract.
 */

export const createMathematics = (deps: PlaybackDeps): OracleAdapter => {
  const players = new Players()
  return defineOracle({
    id: 'mathematics',
    label: 'Demo: Mathematics',
    description: DESCRIPTION,
    contexts: [timesTables(players, deps), growthRaceContext(players, deps), randomGraphContext(players, deps), galtonContext(players, deps), sieveContext(players, deps),
      primeIntervalsContext(), sternBrocotContext(players, deps), pascalContext(players, deps), collatzContext(players, deps)],
  })
}

export const mathematics = (): OracleAdapter => createMathematics({
  now: () => Date.now(),
  setInterval: (run, ms) => setInterval(run, ms),
  clearInterval: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
})
