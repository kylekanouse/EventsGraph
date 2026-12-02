import { Activity, Link, Node, Payload } from '../../../../../../contract'
import { Fraction, SternBrocotEvent, SternBrocotState, fractionId } from '../../domain/sternBrocot'
import { Projector } from '../../playback/Player'

const round = (value: number): number => Number(value.toPrecision(10))

export const fractionOf = (f: Fraction): Node => ({
  id: fractionId(f), label: fractionId(f), kind: 'Fraction',
  attrs: { fraction: fractionId(f), value: round(f.p / f.q), depth: f.depth, path: f.path || 'the root', denominator: f.q },
})

const parentOf = (f: Fraction): Link[] => f.parent ? [{ source: fractionId(f), target: fractionId(f.parent), kind: 'mediantOf' }] : []

/**
 * sternBrocotProjector
 *
 * @description Each fraction, linked to the fraction whose child it is, one level of the tree at a time.
 */

export const sternBrocotProjector = (): Projector<SternBrocotEvent, SternBrocotState> => {
  let count = 0
  return {
    snapshot: (state, at) => ({ type: 'snapshot', at, graph: { nodes: state.fractions.map(fractionOf), links: state.fractions.flatMap(parentOf) } }),
    payloads: (events, _state, at) => events.flatMap((event): Payload[] => {
      const milestone: Activity = { id: `sb${++count}`, at, kind: 'LevelAdded', node: fractionId(event.fractions[0]), label: `Level ${event.depth}: ${event.fractions.length} new fractions, each the mediant of its neighbours` }
      return [{ type: 'delta', at, delta: { upsertNodes: event.fractions.map(fractionOf), upsertLinks: event.fractions.flatMap(parentOf) } }, { type: 'activity', activity: milestone }]
    }),
  }
}
