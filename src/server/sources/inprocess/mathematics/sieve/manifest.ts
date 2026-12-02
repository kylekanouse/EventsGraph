import { ManifestContext, ParamsSchema, ViewSpec } from '../../../../../contract'
import { MAX_SIEVE, MIN_SIEVE } from '../domain/sieve'
import { SPEEDS } from '../playback/Player'

export const CONTEXT_ID: string = 'sieve'

export const LABEL: string = 'Sieve of Eratosthenes'

export const params: ParamsSchema = {
  type: 'object',
  properties: {
    n: { type: 'integer', title: 'Up to', minimum: MIN_SIEVE, maximum: MAX_SIEVE, default: 100, description: `The numbers 2 to N, for N from ${MIN_SIEVE} to ${MAX_SIEVE.toLocaleString('en-GB')}` },
    speed: { type: 'integer', title: 'Steps a second', enum: [...SPEEDS], default: 5, description: 'How fast your own run sieves: one prime or one crossing out a step' },
  },
}

export const fields: NonNullable<ManifestContext['fields']> = {
  node: [
    { key: 'factors', label: 'Factorisation', role: 'primary' },
    { key: 'crossedBy', label: 'Crossed out by', type: 'number', role: 'primary' },
    { key: 'smallestPrime', label: 'Smallest prime factor', role: 'group' },
    { key: 'value', label: 'Number', type: 'number', role: 'detail' },
    { key: 'column', label: 'Column', type: 'number', role: 'position' },
    { key: 'down', label: 'Row, 0 at the top and 1 at the bottom', type: 'number', role: 'position' },
  ],
}

export const kinds: NonNullable<ManifestContext['kinds']> = {
  node: [
    { kind: 'Unsieved', label: 'Not yet sieved', plural: 'Not yet sieved', fields: ['value', 'column', 'down'] },
    { kind: 'SievedPrime', label: 'Prime', plural: 'Primes', fields: ['factors', 'value', 'column', 'down'] },
    { kind: 'SievedPrimePower', label: 'Prime power, crossed out', plural: 'Prime powers, crossed out' },
    { kind: 'SievedComposite', label: 'Composite number, crossed out', plural: 'Composite numbers, crossed out' },
  ],
  link: [{ kind: 'crossedOutBy', label: 'was crossed out by', inverseLabel: 'crossed out' }],
  activity: [
    { kind: 'SievingBy', label: 'Sieving by a prime', outcome: 'ok', salience: 'notable' },
    { kind: 'CrossedOut', label: 'Crossed out', outcome: 'ok', retain: { count: 60 } },
    { kind: 'SieveFinished', label: 'The sieve is done', outcome: 'ok', salience: 'notable' },
  ],
}

export const views: ViewSpec[] = [
  {
    id: 'square', label: 'Rows of ten',
    space: {
      system: 'cartesian',
      x: { property: 'column', domain: [0, 9], range: [-180, 180], constraint: 'pin', label: 'Column' },
      // A range of zero width holds every number in one plane, so the rows lie flat and the layout has nothing to move.
      y: { property: 'value', domain: [0, 1], range: [0, 0], constraint: 'pin' },
      z: { property: 'down', domain: [0, 1], range: [-180, 180], constraint: 'pin', label: 'Row' },
    },
    scale: { metres: 1, height: 1 },
    layers: [{ id: 'relation:crossedOutBy', visible: false }],
    navigation: { desktop: 'orbit', headset: 'grab' },
  },
  { id: 'cloud', label: 'Gathered by prime', space: { system: 'cartesian' }, unplaced: 'free', navigation: { desktop: 'orbit', headset: 'grab' } },
]
