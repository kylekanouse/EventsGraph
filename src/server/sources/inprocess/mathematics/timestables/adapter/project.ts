import { Activity, Link, Node, Payload } from '../../../../../../contract'
import { ModularMapEvent, ModularMapState } from '../../domain/modularMap'
import { Projector } from '../../playback/Player'

const round = (value: number): number => Math.round(value * 10000) / 10000

export const residueOf = (state: ModularMapState, k: number): Node => ({
  id: String(k),
  label: String(k),
  kind: 'Residue',
  attrs: { residue: k, turn: round(360 * k / state.n), image: state.image(k), preimages: state.preimages(k) },
})

export const chordOf = (state: ModularMapState, k: number): Link => ({
  source: String(k), target: String(state.image(k)), kind: 'times', label: `${k} × ${state.m} ≡ ${state.image(k)} (mod ${state.n})`,
})

const drawnChords = (state: ModularMapState): Link[] => {
  const out: Link[] = []
  for (let k = 0; k < state.drawn; k++) { if (!state.isFixed(k)) { out.push(chordOf(state, k)) } }
  return out
}

/**
 * timesTablesProjector
 *
 * @description The residues on their circle and the chords drawn so far, as a snapshot; each step as a delta adding
 *              its chord and an activity along it, or at a fixed point; the figure's completion as a milestone.
 */

export const timesTablesProjector = (): Projector<ModularMapEvent, ModularMapState> => {
  let count = 0
  const id = (): string => `t${++count}`
  return {
    snapshot: (state, at) => ({
      type: 'snapshot', at,
      graph: { nodes: Array.from({ length: state.n }, (_v, k) => residueOf(state, k)), links: drawnChords(state) },
    }),
    payloads: (events, state, at) => {
      const added: Link[] = [], milestones: Activity[] = [], routine: Activity[] = []
      events.forEach((event) => {
        if (event.type === 'ChordDrawn') {
          added.push(chordOf(state, event.from))
          routine.push({ id: id(), at, kind: 'ChordDrawn', source: String(event.from), target: String(event.to), label: `${event.from} × ${state.m} ≡ ${event.to} (mod ${state.n})` })
        } else if (event.type === 'FixedPoint') {
          routine.push({ id: id(), at, kind: 'FixedPoint', node: String(event.residue), label: `${event.residue} × ${state.m} ≡ ${event.residue} (mod ${state.n}): it stays where it is` })
        } else {
          const last = event.n - 1
          milestones.push({ id: id(), at, kind: 'FigureCompleted', source: String(last), target: String(state.image(last)), label: `Every residue below ${event.n} multiplied by ${event.m}: the figure is complete` })
        }
      })
      const out: Payload[] = added.length ? [{ type: 'delta', at, delta: { upsertLinks: added } }] : []
      return [...out, ...milestones.map((activity): Payload => ({ type: 'activity', activity })), ...routine.map((activity): Payload => ({ type: 'activity', activity }))]
    },
  }
}
