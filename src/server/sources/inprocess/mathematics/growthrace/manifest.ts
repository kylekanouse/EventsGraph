import { ManifestContext, ParamsSchema, ViewSpec } from '../../../../../contract'
import { FIRST_N, GROWTH_FUNCTIONS, MAX_N } from '../domain/growthRace'
import { SPEEDS } from '../playback/Player'
import { FUNCTION_LABEL, KIND } from './adapter/project'

export const CONTEXT_ID: string = 'growth-race'

export const LABEL: string = 'Growth race'

export const params: ParamsSchema = {
  type: 'object',
  properties: {
    upTo: { type: 'integer', title: 'Up to n', minimum: FIRST_N + 1, maximum: MAX_N, default: MAX_N, description: `How far n climbs, from ${FIRST_N + 1} to ${MAX_N}` },
    speed: { type: 'integer', title: 'Steps a second', enum: [...SPEEDS], default: 5, description: 'How fast n climbs in your own run, one value of n a step' },
  },
}

export const fields: NonNullable<ManifestContext['fields']> = {
  node: [
    { key: 'approx', label: 'Value', role: 'primary' },
    { key: 'exact', label: 'Every digit', role: 'secondary' },
    { key: 'digits', label: 'Digits', type: 'number', role: 'detail' },
    { key: 'n', label: 'n', type: 'number', role: 'position' },
    { key: 'log10', label: 'Size: log₁₀ of the value', type: 'number', role: 'position' },
  ],
}

const ROUTINE_RETAIN = { count: 60 }

export const kinds: NonNullable<ManifestContext['kinds']> = {
  node: GROWTH_FUNCTIONS.map((fn) => ({ kind: KIND[fn], label: FUNCTION_LABEL[fn], plural: FUNCTION_LABEL[fn], ...(fn === 'linearithmic' ? { fields: ['approx', 'n', 'log10'] } : {}) })),
  link: [{ kind: 'next', label: 'is followed by', inverseLabel: 'follows' }],
  activity: [
    { kind: 'Advanced', label: 'n climbs', outcome: 'ok', retain: ROUTINE_RETAIN },
    { kind: 'Overtook', label: 'Overtakes', outcome: 'ok', salience: 'notable' },
  ],
}

export const views: ViewSpec[] = [
  {
    id: 'race', label: 'Race (log)',
    space: {
      system: 'cartesian',
      x: { property: 'n', domain: [0, MAX_N], range: [-300, 300], constraint: 'pin', label: 'n' },
      y: { property: 'log10', domain: [0, 160], range: [-150, 250], constraint: 'pin', label: 'Size: log₁₀ of the value' },
      // A range of zero width holds every body in one plane, so the race is flat and the layout has nothing to move.
      z: { property: 'n', domain: [0, 1], range: [0, 0], constraint: 'pin' },
    },
    foundation: [
      { id: 'n', label: 'n', hint: 'Each value of n the race has reached', primitive: 'axis', generate: { axis: 'x', ticks: { step: 10 } }, style: { color: 'ground.line', opacity: 0.7 } },
      { id: 'size', label: 'Powers of ten', hint: 'Height is the value\'s power of ten, so each step up is ten times larger', primitive: 'axis', generate: { axis: 'y', ticks: { step: 20, format: 'power' } }, style: { color: 'ground.line', opacity: 0.7 } },
      { id: 'landmarks', label: 'Landmarks', hint: 'A million, a trillion and a googol, at their powers of ten', primitive: 'labels', asset: 'landmarks-power-exponents', generate: { on: ['y', 'x'] }, style: { color: 'ground.line' } },
    ],
    navigation: { desktop: 'orbit', headset: 'grab' },
  },
]
