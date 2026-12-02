import { Activity, Link, Node, Payload } from '../../../../../../contract'
import { GaltonEvent, GaltonState } from '../../domain/galton'
import { Projector } from '../../playback/Player'

const round = (value: number, places: number): number => Number(value.toFixed(places))

// Provisional: a landing is notable when its chance is 1 in 100 or less, its rarity −log₁₀ of that chance.
export const NOTABLE_RARITY: number = 2

// Board units: across from −1 to 1 whatever the rows, and up with the tallest stack expected once every ball has
// fallen at 1 and the pegs above it, so every board fills the one static view.
const across = (state: GaltonState, slot: number, row: number): number => round((slot - row / 2) / (state.rows / 2 + 0.5), 5)

const tallest = (state: GaltonState): number => Math.max(...Array.from({ length: state.rows + 1 }, (_v, k) => state.expected(k)))

// Balls and pegs carry no label, so the label budget goes to the bins and their expected counts; their ids read as
// titles in panels instead.
const pegId = (row: number, slot: number): string => `Peg ${row + 1}.${slot + 1}`

const binId = (bin: number): string => `b${bin}`

const pegOf = (state: GaltonState, row: number, slot: number): Node => ({
  id: pegId(row, slot), kind: 'Peg',
  attrs: { row: row + 1, across: across(state, slot, row), up: round(1.15 + 0.85 * (state.rows - 1 - row) / Math.max(1, state.rows - 1), 5) },
})

const binOf = (state: GaltonState, bin: number): Node => ({
  id: binId(bin), label: `Bin ${bin}`, kind: 'Bin',
  attrs: { bin, count: state.count(bin), expected: round(state.expectedSoFar(bin), 1), chance: round(100 * state.chance(bin), 3), across: across(state, bin, state.rows), up: 0 },
})

const expectedOf = (state: GaltonState, bin: number): Node => ({
  id: `e${bin}`, label: `Expected ${bin}`, kind: 'Expected',
  attrs: { bin, expected: round(state.expectedSoFar(bin), 1), across: across(state, bin, state.rows), up: round(state.expectedSoFar(bin) / tallest(state), 5) },
})

const ballOf = (state: GaltonState, i: number): Node => {
  const { bin, height } = state.ball(i)
  return { id: `Ball ${i + 1}`, kind: 'Ball', attrs: { bin, height: height + 1, across: across(state, bin, state.rows), up: round((height + 0.5) / tallest(state), 5) } }
}

const board = (state: GaltonState): { nodes: Node[], links: Link[] } => {
  const nodes: Node[] = [], links: Link[] = []
  for (let row = 0; row < state.rows; row++) {
    for (let slot = 0; slot <= row; slot++) {
      nodes.push(pegOf(state, row, slot))
      ;[slot, slot + 1].forEach((below) => links.push({ source: pegId(row, slot), target: row === state.rows - 1 ? binId(below) : pegId(row + 1, below), kind: 'falls' }))
    }
  }
  for (let bin = 0; bin <= state.rows; bin++) { nodes.push(binOf(state, bin), expectedOf(state, bin)) }
  return { nodes, links }
}

/**
 * galtonProjector
 *
 * @description The pegs, the bins, each bin's expected count as its own body, and every ball that has landed,
 *              stacked in its bin. Each landing adds the ball, raises every bin's expected count for the balls dropped so
 *              far, and falls along the last peg's link into its bin.
 */

export const galtonProjector = (): Projector<GaltonEvent, GaltonState> => {
  let count = 0
  const id = (): string => `l${++count}`
  return {
    snapshot: (state, at) => {
      const { nodes, links } = board(state)
      for (let i = 0; i < state.dropped; i++) { nodes.push(ballOf(state, i)) }
      return { type: 'snapshot', at, graph: { nodes, links } }
    },
    payloads: (events, state, at) => {
      const balls: Node[] = [], notable: Activity[] = [], routine: Activity[] = []
      events.forEach((event) => {
        if (event.type !== 'BallLanded') { return }
        balls.push(ballOf(state, event.ball))
        const rarity = round(-Math.log10(state.chance(event.bin)), 2)
        const activity: Activity = {
          id: id(), at, kind: 'BallLanded', source: pegId(state.rows - 1, event.from), target: binId(event.bin), attrs: { rarity },
          label: `Ball ${event.ball + 1} landed in bin ${event.bin}, a 1 in ${Math.round(1 / state.chance(event.bin)).toLocaleString('en-GB')} chance`,
        }
        ;(rarity >= NOTABLE_RARITY ? notable : routine).push(activity)
      })
      if (!balls.length) { return [] }
      return [
        { type: 'delta', at, delta: { upsertNodes: [...balls, ...Array.from({ length: state.rows + 1 }, (_v, bin) => [binOf(state, bin), expectedOf(state, bin)]).flat()] } },
        ...notable.map((activity): Payload => ({ type: 'activity', activity })),
        ...routine.map((activity): Payload => ({ type: 'activity', activity })),
      ]
    },
  }
}
