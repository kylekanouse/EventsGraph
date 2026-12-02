import { Intent, ManifestContext, ParamsSchema, ViewSpec } from '../../../../../contract'
import { MAX_RESIDUES } from '../domain/modularMap'
import { SPEEDS } from '../playback/Player'

export const CONTEXT_ID: string = 'times-tables'

export const LABEL: string = 'Times tables on a circle'

export const params: ParamsSchema = {
  type: 'object',
  properties: {
    n: { type: 'integer', title: 'Residues', minimum: 3, maximum: MAX_RESIDUES, default: 200, description: `The residues 0 to n − 1 around the circle, n from 3 to ${MAX_RESIDUES}` },
    m: { type: 'integer', title: 'Multiplier', minimum: 2, maximum: MAX_RESIDUES - 1, default: 2, description: 'Each residue k is joined to m·k mod n; m is below n. 2 draws a cardioid, 3 a nephroid' },
    speed: { type: 'integer', title: 'Steps a second', enum: [...SPEEDS], default: 25, description: 'How fast your own run draws its chords, one residue a step' },
  },
}

export const fields: NonNullable<ManifestContext['fields']> = {
  node: [
    { key: 'residue', label: 'Residue', type: 'number', role: 'primary' },
    { key: 'image', label: 'Multiplied by m, mod n', type: 'number', role: 'primary' },
    { key: 'preimages', label: 'Residues sent to it', type: 'number', role: 'secondary' },
    { key: 'turn', label: 'Place on the circle', type: 'number', unit: '°', role: 'position' },
  ],
}

const ROUTINE_RETAIN = { count: 60 }

export const kinds: NonNullable<ManifestContext['kinds']> = {
  node: [{ kind: 'Residue', label: 'Residue', plural: 'Residues', magnitude: { from: 'preimages', domain: [0, 4] } }],
  link: [{ kind: 'times', label: 'times m is', inverseLabel: 'is m times' }],
  activity: [
    { kind: 'ChordDrawn', label: 'Chord drawn', outcome: 'ok', retain: ROUTINE_RETAIN },
    { kind: 'FixedPoint', label: 'Fixed point', outcome: 'ok', retain: ROUTINE_RETAIN },
    { kind: 'FigureCompleted', label: 'Figure complete', outcome: 'ok', salience: 'notable' },
  ],
}

export const MULTIPLIERS: number[] = [2, 3, 4, 5, 6, 7, 8, 9, 10]

export const MULTIPLIER: Intent = {
  intent: 'multiplier', label: 'Multiplier', target: 'scene', effect: 'read', result: 'message',
  description: 'Draw your own run again from the start with another multiplier m, each residue k joined to m·k mod n',
  params: { type: 'object', properties: { m: { type: 'integer', title: 'Multiplier', enum: MULTIPLIERS } }, required: ['m'] },
}

const FRACTIONS: string[] = ['0', 'n/12', 'n/6', 'n/4', 'n/3', '5n/12', 'n/2', '7n/12', '2n/3', '3n/4', '5n/6', '11n/12']

export const views: ViewSpec[] = [
  {
    id: 'clock', label: 'Clock',
    // The radius has no width, so every residue sits on the one circle at its share of the turn.
    space: {
      system: 'polar',
      radius: { property: 'residue', domain: [0, 1], range: [240, 240], constraint: 'pin' },
      angle: { property: 'turn', domain: [0, 360], range: [0, 360], constraint: 'pin', label: 'Place on the circle' },
    },
    scale: { metres: 1.2, height: 1 },
    foundation: [
      { id: 'face', label: 'Clock face', hint: 'The circle the residues sit on, 0 at the top and counting clockwise', primitive: 'shells', generate: { values: [0] }, style: { color: 'ground.line', opacity: 0.6 } },
      { id: 'twelfths', label: 'Twelfths of n', hint: 'Spokes where the residues n/12, n/6, n/4 and so on sit, whatever n is', primitive: 'shells', generate: { axis: 'angle', step: 30, labels: FRACTIONS }, style: { color: 'ground.grid', opacity: 0.4 } },
    ],
    navigation: { desktop: 'orbit', headset: 'grab' },
  },
]
