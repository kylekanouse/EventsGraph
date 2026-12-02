import { ManifestContext, ParamsSchema, ViewSpec } from '../../../../../contract'
import { MAX_BALLS, MAX_ROWS, MIN_ROWS } from '../domain/galton'
import { SPEEDS } from '../playback/Player'
import { NOTABLE_RARITY } from './adapter/project'

export const CONTEXT_ID: string = 'galton-board'

export const LABEL: string = 'Galton board'

export const params: ParamsSchema = {
  type: 'object',
  properties: {
    rows: { type: 'integer', title: 'Rows of pegs', minimum: MIN_ROWS, maximum: MAX_ROWS, default: 12, description: `From ${MIN_ROWS} to ${MAX_ROWS} rows; a board of r rows has r + 1 bins` },
    balls: { type: 'integer', title: 'Balls', minimum: 1, maximum: MAX_BALLS, default: 1000, description: `How many balls fall, up to ${MAX_BALLS.toLocaleString('en-GB')}` },
    seed: { type: 'integer', title: 'Seed', minimum: 1, maximum: 1000000, default: 1, description: 'The same seed drops the same balls into the same bins' },
    speed: { type: 'integer', title: 'Balls a second', enum: [...SPEEDS], default: 25, description: 'How fast balls fall in your own run, one a step' },
  },
}

export const fields: NonNullable<ManifestContext['fields']> = {
  node: [
    { key: 'count', label: 'Balls in it', type: 'number', role: 'primary' },
    { key: 'expected', label: 'Expected for the balls dropped so far', type: 'number', role: 'primary' },
    { key: 'chance', label: 'Chance a ball lands here', type: 'number', unit: '%', role: 'secondary' },
    { key: 'bin', label: 'Bin', type: 'number', role: 'secondary' },
    { key: 'height', label: 'Place in its stack', type: 'number', role: 'detail' },
    { key: 'row', label: 'Row', type: 'number', role: 'detail' },
    { key: 'across', label: 'Across the board', type: 'number', role: 'position' },
    { key: 'up', label: 'Up the board, 1 at the tallest stack expected when every ball has fallen', type: 'number', role: 'position' },
  ],
  activity: [{ key: 'rarity', label: 'Rarity: how many powers of ten less likely than certain', type: 'number' }],
}

export const kinds: NonNullable<ManifestContext['kinds']> = {
  node: [
    { kind: 'Peg', label: 'Peg', plural: 'Pegs', fields: ['row', 'across', 'up'] },
    { kind: 'Bin', label: 'Bin', plural: 'Bins', fields: ['bin', 'count', 'expected', 'chance', 'across', 'up'] },
    { kind: 'Ball', label: 'Ball', plural: 'Balls', fields: ['bin', 'height', 'across', 'up'] },
    { kind: 'Expected', label: 'Expected (binomial)', plural: 'Expected (binomial)', fields: ['bin', 'expected', 'across', 'up'] },
  ],
  link: [{ kind: 'falls', label: 'falls to', inverseLabel: 'is fallen to from' }],
  activity: [
    {
      kind: 'BallLanded', label: 'Ball landed', outcome: 'ok', retain: { count: 60 },
      salience: { from: 'rarity', steps: [[0, 'routine'], [NOTABLE_RARITY, 'notable']] }, magnitude: { from: 'rarity', domain: [0, 6] },
    },
  ],
}

export const views: ViewSpec[] = [
  {
    id: 'board', label: 'Board',
    space: {
      system: 'cartesian',
      x: { property: 'across', domain: [-1, 1], range: [-300, 300], constraint: 'pin', label: 'Across the board' },
      y: { property: 'up', domain: [0, 2], range: [-200, 250], constraint: 'pin', label: 'Up the board' },
      // A range of zero width holds every body in one plane, so the board is flat and the layout has nothing to move.
      z: { property: 'up', domain: [0, 1], range: [0, 0], constraint: 'pin' },
    },
    foundation: [{ id: 'floor', label: 'Floor of the bins', hint: 'Balls stack up from here in the bin they land in', primitive: 'axis', generate: { axis: 'x' }, style: { color: 'ground.line', opacity: 0.6 } }],
    layers: [{ id: 'type:Expected', hint: 'Where each stack is expected to reach for the balls dropped so far: the binomial count, which is theory, not a ball' }],
    navigation: { desktop: 'orbit', headset: 'grab' },
  },
]
