import { Intent, ManifestContext, ParamsSchema, ViewSpec } from '../../../../contract'
import { SIZE_VALUES } from './domain/integers'
import { SMALLEST_PRIME_VALUES } from './adapter/project'
import { ROUTINE_KINDS, STORY_VALUES } from './adapter/activity'

export const CONTEXT_ID: string = 'integers'

export const DESCRIPTION: string = 'Mathematics, not measurements: every integer from 2 to N, each linked to the numbers it becomes when divided by one of its prime factors. '
  + 'N is 2,000, 5,000, 10,000 or 20,000 by size.'

export const params: ParamsSchema = {
  type: 'object',
  properties: {
    size: {
      type: 'string', title: 'Size', enum: [...SIZE_VALUES], default: 'medium',
      description: 'Every integer from 2 to 2,000, 5,000, 10,000 or 20,000. Large and xl are for desktops and are not yet measured on a headset.',
    },
    story: {
      type: 'string', title: 'Story', enum: [...STORY_VALUES], default: 'walks',
      description: 'walks: numbers divided by a prime factor, hop by hop, down to a prime; sieve: the sieve of Eratosthenes crossing out multiples',
    },
  },
}

export const fields: NonNullable<ManifestContext['fields']> = {
  node: [
    { key: 'factors', label: 'Factorisation', role: 'primary' },
    { key: 'divisors', label: 'Divisors', type: 'number', role: 'primary' },
    { key: 'omega', label: 'Prime factors (with repeats)', type: 'number', role: 'secondary' },
    { key: 'distinct', label: 'Distinct prime factors', type: 'number', role: 'detail' },
    { key: 'smallestPrime', label: 'Smallest prime factor', role: 'group' },
    { key: 'spiralR', label: 'Spiral radius', type: 'number', role: 'position' },
    { key: 'spiralTurn', label: 'Spiral turn', type: 'number', unit: '°', role: 'position' },
  ],
  link: [
    { key: 'prime', label: 'Divided by', type: 'number', role: 'detail' },
  ],
  activity: [
    { key: 'prime', label: 'Prime', type: 'number' },
  ],
}

// Routine activities are capped in the event log, which leaves room for the primes reached and sieved by.
const ROUTINE_RETAIN = { count: 60 }

const ACTIVITY_LABELS: Record<string, string> = { FactorStep: 'Division by a prime', SieveCross: 'Crossed out', PrimeReached: 'Prime reached', SievePrime: 'Sieving by a prime' }

// Linear, so most numbers stay small and only the highly divisible ones grow into hubs.
const DIVISORS = { from: 'divisors', domain: [2, 80] as [number, number] }

export const kinds: NonNullable<ManifestContext['kinds']> = {
  node: [
    { kind: 'Prime', label: 'Prime', plural: 'Primes', magnitude: DIVISORS },
    { kind: 'PrimePower', label: 'Prime power', plural: 'Prime powers', magnitude: DIVISORS },
    { kind: 'Composite', label: 'Composite number', plural: 'Composite numbers', magnitude: DIVISORS },
  ],
  link: [
    { kind: 'divisor', label: 'is a multiple of', inverseLabel: 'divides' },
  ],
  activity: [
    ...ROUTINE_KINDS.map((kind) => ({ kind, label: ACTIVITY_LABELS[kind], outcome: 'ok' as const, retain: ROUTINE_RETAIN })),
    { kind: 'PrimeReached', label: ACTIVITY_LABELS.PrimeReached, outcome: 'ok' },
    { kind: 'SievePrime', label: ACTIVITY_LABELS.SievePrime, outcome: 'ok' },
  ],
}

const SMALLEST_PRIME_LABELS: Record<typeof SMALLEST_PRIME_VALUES[number], string> = {
  '2': 'Even', '3': 'Smallest prime factor 3', '5': 'Smallest prime factor 5', '7': 'Smallest prime factor 7', '11+': 'Smallest prime factor 11 or more',
}

const subLayers = SMALLEST_PRIME_VALUES.map((value) => ({
  id: `composite:${value}`, label: SMALLEST_PRIME_LABELS[value], parent: 'type:Composite', select: { type: 'Composite', where: { smallestPrime: value } },
}))

const layers: ViewSpec['layers'] = [
  { id: 'type:Composite', filter: { property: 'divisors', label: 'Show from divisor count', domain: [2, 80], step: 1 } },
  ...subLayers,
  { id: 'relation:divisor', label: 'Division by a prime' },
]

const navigation: ViewSpec['navigation'] = { desktop: 'fly', headset: 'grab' }

export const LEVELS: string[] = Array.from({ length: 14 }, (_, i) => String(i + 1))

export const views: ViewSpec[] = [
  { id: 'cloud', label: 'Cloud', space: { system: 'cartesian' }, unplaced: 'free', layers, navigation },
  {
    id: 'levels', label: 'Levels',
    space: { system: 'cartesian', y: { property: 'omega', scale: 'ordinal', order: LEVELS, range: [-150, 150], constraint: 'pin', label: 'Prime factors, counted with repeats' } },
    scale: { metres: 1.2, height: 1.1 }, home: { desktop: { position: [0, 260, 640], target: [0, 0, 0] } }, unplaced: 'free',
    foundation: [{ id: 'levels', label: 'Levels', primitive: 'bands', generate: { axis: 'y', values: LEVELS, labels: LEVELS.map((level) => level === '1' ? '1 (primes)' : level) }, style: { color: 'ground.band', opacity: 0.45 } }],
    layers, navigation,
  },
  {
    id: 'spiral', label: 'Spiral',
    space: { system: 'polar', radius: { property: 'spiralR', domain: [0, 1], range: [0, 300], constraint: 'pin' }, angle: { property: 'spiralTurn', domain: [0, 360], range: [0, 360] } },
    scale: { metres: 1.2, height: 1 }, home: { desktop: { position: [0, 620, 40], target: [0, 0, 0] } },
    layers, navigation,
  },
]

export const FACTOR: Intent = {
  intent: 'factor', label: 'Factor', target: 'node', effect: 'read', result: 'details',
  description: 'The number\'s factorisation, divisors, divisor sum, totient, and where it sits in this graph',
}
