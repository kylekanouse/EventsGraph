import { Activity, Link, Node, Payload } from '../../../../../../contract'
import { FIRST_N, GROWTH_FUNCTIONS, GrowthFunction, GrowthRaceEvent, GrowthRaceState, GrowthValue } from '../../domain/growthRace'
import { Projector } from '../../playback/Player'

export const KIND: Record<GrowthFunction, string> = { linear: 'Linear', linearithmic: 'Linearithmic', quadratic: 'Quadratic', exponential: 'Exponential', factorial: 'Factorial' }

export const FUNCTION_LABEL: Record<GrowthFunction, string> = { linear: 'n', linearithmic: 'n log₂ n', quadratic: 'n²', exponential: '2ⁿ', factorial: 'n!' }

const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹'

const superscript = (n: number): string => String(n).split('').map((digit) => SUPERSCRIPT[Number(digit)]).join('')

const nameAt = (fn: GrowthFunction, n: number): string => {
  switch (fn) {
    case 'linear': return String(n)
    case 'linearithmic': return `${n} log₂ ${n}`
    case 'quadratic': return `${n}²`
    case 'exponential': return `2${superscript(n)}`
    case 'factorial': return `${n}!`
  }
}

// A point is named as it is written, with its function, so a panel's title reads 2¹⁰ (2ⁿ) whether or not it carries a
// label; the function tells 2² (n²) from 2² (2ⁿ).
export const idOf = (fn: GrowthFunction, n: number): string => `${nameAt(fn, n)} (${FUNCTION_LABEL[fn]})`

const round = (value: number, places: number): number => Number(value.toFixed(places))

// Short enough to read in a label: every digit up to twelve, else the leading digits and the power.
export const shortText = (value: GrowthValue): string => value.exact ? value.exact.text(12) : String(round(value.approx, 2))

// Only each curve's front carries a label, so the label budget names where the race is rather than every point.
export const pointOf = (fn: GrowthFunction, n: number, value: GrowthValue, front: boolean = false): Node => ({
  id: idOf(fn, n),
  ...(front ? { label: nameAt(fn, n) } : {}),
  kind: KIND[fn],
  attrs: {
    n,
    log10: round(value.log10, 4),
    approx: shortText(value),
    ...(value.exact ? { exact: value.exact.text(2000), digits: value.exact.digits } : {}),
  },
})

const stepOf = (fn: GrowthFunction, n: number): Link => ({ source: idOf(fn, n - 1), target: idOf(fn, n), kind: 'next' })

/**
 * growthRaceProjector
 *
 * @description One body per function and n reached, linked along each function's curve; each step as a delta adding
 *              the next bodies, an activity along each curve, and a milestone at every overtaking.
 */

export const growthRaceProjector = (): Projector<GrowthRaceEvent, GrowthRaceState> => {
  let count = 0
  const id = (): string => `g${++count}`
  return {
    snapshot: (state, at) => {
      const nodes: Node[] = [], links: Link[] = []
      for (let n = FIRST_N; n <= state.n; n++) {
        GROWTH_FUNCTIONS.forEach((fn) => {
          nodes.push(pointOf(fn, n, state.value(fn, n), n === state.n))
          if (n > FIRST_N) { links.push(stepOf(fn, n)) }
        })
      }
      return { type: 'snapshot', at, graph: { nodes, links } }
    },
    payloads: (events, state, at) => {
      const nodes: Node[] = [], links: Link[] = [], milestones: Activity[] = [], routine: Activity[] = []
      const first = Math.min(...events.flatMap((event) => event.type === 'Advanced' ? [event.n] : []))
      if (Number.isFinite(first) && first > FIRST_N) { GROWTH_FUNCTIONS.forEach((fn) => nodes.push(pointOf(fn, first - 1, state.value(fn, first - 1)))) }
      events.forEach((event) => {
        if (event.type === 'Advanced') {
          nodes.push(pointOf(event.fn, event.n, event.value, event.n === state.n))
          if (event.n > FIRST_N) {
            links.push(stepOf(event.fn, event.n))
            routine.push({ id: id(), at, kind: 'Advanced', source: idOf(event.fn, event.n - 1), target: idOf(event.fn, event.n), label: `${nameAt(event.fn, event.n)} = ${shortText(event.value)}` })
          } else {
            routine.push({ id: id(), at, kind: 'Advanced', node: idOf(event.fn, event.n), label: `${nameAt(event.fn, event.n)} = ${shortText(event.value)}` })
          }
        } else {
          milestones.push({
            id: id(), at, kind: 'Overtook', node: idOf(event.fn, event.n),
            label: `${FUNCTION_LABEL[event.fn]} passes ${FUNCTION_LABEL[event.other]} at n = ${event.n}: ${shortText(event.value)} > ${shortText(event.otherValue)}`,
          })
        }
      })
      const delta: Payload[] = nodes.length ? [{ type: 'delta', at, delta: { upsertNodes: nodes, ...(links.length ? { upsertLinks: links } : {}) } }] : []
      return [...delta, ...milestones.map((activity): Payload => ({ type: 'activity', activity })), ...routine.map((activity): Payload => ({ type: 'activity', activity }))]
    },
  }
}
