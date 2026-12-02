import { ManifestContext, ParamsSchema, ViewSpec } from '../../../../../contract'
import { ContextDefinition } from '../../defineOracle'
import { MAX_DEPTH, sternBrocot } from '../domain/sternBrocot'
import { PlaybackDeps, Player, Players, SPEEDS, Speed } from '../playback/Player'
import { playbackIntents } from '../playback/intents'
import { sternBrocotProjector } from './adapter/project'

export const CONTEXT_ID: string = 'stern-brocot'

const params: ParamsSchema = {
  type: 'object',
  properties: {
    depth: { type: 'integer', title: 'Levels', minimum: 1, maximum: MAX_DEPTH, default: 8, description: `How many levels the tree grows to, up to ${MAX_DEPTH}; level d holds 2^(d − 1) fractions` },
    speed: { type: 'integer', title: 'Levels a second', enum: [...SPEEDS], default: 1, description: 'How fast your own run adds levels' },
  },
}

const fields: NonNullable<ManifestContext['fields']> = {
  node: [
    { key: 'fraction', label: 'Fraction', role: 'primary' },
    { key: 'path', label: 'Turns from 1/1 (L smaller, R larger)', role: 'secondary' },
    { key: 'denominator', label: 'Denominator', type: 'number', role: 'detail' },
    { key: 'value', label: 'Value', type: 'number', role: 'position' },
    { key: 'depth', label: 'Level', type: 'number', role: 'position' },
  ],
}

const kinds: NonNullable<ManifestContext['kinds']> = {
  node: [{ kind: 'Fraction', label: 'Fraction', plural: 'Fractions' }],
  link: [{ kind: 'mediantOf', label: 'is a child of', inverseLabel: 'is the parent of' }],
  activity: [{ kind: 'LevelAdded', label: 'Level added', outcome: 'ok' }],
}

const views: ViewSpec[] = [
  {
    id: 'tree-over-line', label: 'Tree over a line',
    space: {
      system: 'cartesian',
      x: { property: 'value', scale: 'log', domain: [1 / MAX_DEPTH, MAX_DEPTH], range: [-400, 400], constraint: 'pin', label: 'Value' },
      y: { property: 'depth', domain: [1, MAX_DEPTH], range: [250, -250], constraint: 'pin', label: 'Level' },
      // A range of zero width holds the tree in one plane, so it hangs flat over its line.
      z: { property: 'depth', domain: [0, 1], range: [0, 0], constraint: 'pin' },
    },
    foundation: [{
      id: 'line', label: 'Number line (log)', hint: 'Each fraction above its value; on a log line 1/n and n sit the same distance either side of 1',
      primitive: 'axis', generate: { axis: 'x', ticks: { decades: true, minor: true } }, style: { color: 'ground.line', opacity: 0.7 },
    }],
    navigation: { desktop: 'orbit', headset: 'grab' },
  },
  { id: 'tree', label: 'Tree', space: { system: 'cartesian' }, unplaced: 'free', navigation: { desktop: 'orbit', headset: 'grab' } },
]

/**
 * sternBrocotContext
 *
 * @description The Stern–Brocot tree of the positive fractions hanging over a log number line, in each viewer's run.
 */

export const sternBrocotContext = (players: Players, deps: PlaybackDeps): ContextDefinition => ({
  id: CONTEXT_ID, label: 'Stern–Brocot tree', streamable: true, params, fields, kinds, views,
  intents: playbackIntents(players),
  open: (values, sink, subscriber) => players.open(subscriber, new Player(sternBrocot(values.depth as number), sternBrocotProjector(), sink, deps, values.speed as Speed, `${CONTEXT_ID} depth=${values.depth}`)),
})
