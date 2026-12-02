import { FoundationSpec, Intent, ManifestContext, ParamsSchema, ViewSpec } from '../../../../contract'
import { LARGEST, SIZE_VALUES } from './domain/integers'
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
    { key: 'value', label: 'Number', type: 'number', role: 'position', coordinate: 'value' },
    { key: 'primes', label: 'Primes up to it', type: 'number', role: 'position' },
    { key: 'departure', label: 'Primes up to it, less the estimate n / ln n', type: 'number', role: 'position' },
    { key: 'ulamX', label: 'Ulam spiral column', type: 'number', role: 'position' },
    { key: 'ulamZ', label: 'Ulam spiral row', type: 'number', role: 'position' },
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

// Lines and plots are read from in front, or from above when flat, so they orbit rather than fly.
const plotNavigation: ViewSpec['navigation'] = { desktop: 'orbit', headset: 'grab' }

// One domain for every size, so a number sits at the same place on the line whatever N is. The number lines themselves
// are earned from the value coordinate, fitted to each size.
const VALUE = { property: 'value', range: [-400, 400] as [number, number], constraint: 'pin' as const, label: 'Number' }

const LINEAR_VALUE = { ...VALUE, domain: [0, LARGEST] as [number, number] }

const LOG_VALUE = { ...VALUE, scale: 'log' as const, domain: [1, LARGEST] as [number, number] }

// A range of zero width holds every placed node in one plane, so the view is flat and the layout has nothing to move.
const flatAt = (property: string): { property: string, domain: [number, number], range: [number, number], constraint: 'pin' } => ({ property, domain: [0, 1], range: [0, 0], constraint: 'pin' })

const SPIRAL_CELLS: [number, number] = [-71, 71]

// Lines and plots are about where each number sits, so their division links start hidden; the Layers panel shows them.
const placementLayers: ViewSpec['layers'] = (layers ?? []).map((layer) => layer.id === 'relation:divisor' ? { ...layer, visible: false } : layer)

// The spiral's diagonals are a pattern of primes, so the view opens on the primes alone.
const ulamLayers: ViewSpec['layers'] = [
  ...(placementLayers ?? []).map((layer) => layer.id === 'type:Composite' ? { ...layer, visible: false } : layer),
  { id: 'type:PrimePower', visible: false },
]

const valueAxis = (id: string, ticks: NonNullable<NonNullable<FoundationSpec['generate']>['ticks']>, through?: 'origin'): FoundationSpec => ({
  id, label: 'Number line', hint: 'Each number at its value along the line', primitive: 'axis',
  generate: { axis: 'x', ticks, ...(through ? { through } : {}) }, style: { color: 'ground.line', opacity: 0.7 },
})

const levelBands: FoundationSpec = { id: 'levels', label: 'Levels', hint: 'Each number at its count of prime factors, with repeats', primitive: 'bands', generate: { axis: 'y', values: LEVELS, labels: LEVELS.map((level) => level === '1' ? '1 (primes)' : level) }, style: { color: 'ground.band', opacity: 0.45 } }

export const views: ViewSpec[] = [
  { id: 'cloud', label: 'Cloud', space: { system: 'cartesian' }, unplaced: 'free', layers, navigation },
  {
    id: 'levels', label: 'Levels',
    space: { system: 'cartesian', y: { property: 'omega', scale: 'ordinal', order: LEVELS, range: [-150, 150], constraint: 'pin', label: 'Prime factors, counted with repeats' } },
    scale: { metres: 1.2, height: 1.1 }, home: { desktop: { position: [0, 260, 640], target: [0, 0, 0] } }, unplaced: 'free',
    foundation: [levelBands],
    layers, navigation,
  },
  {
    id: 'spiral', label: 'Spiral',
    space: { system: 'polar', radius: { property: 'spiralR', domain: [0, 1], range: [0, 300], constraint: 'pin' }, angle: { property: 'spiralTurn', domain: [0, 360], range: [0, 360] } },
    scale: { metres: 1.2, height: 1 }, home: { desktop: { position: [0, 620, 40], target: [0, 0, 0] } },
    layers, navigation,
  },
  {
    id: 'levels-line', label: 'Levels over a line',
    space: { system: 'cartesian', x: LOG_VALUE, y: { property: 'omega', scale: 'ordinal', order: LEVELS, range: [-150, 150], constraint: 'pin', label: 'Prime factors, counted with repeats' }, z: flatAt('value') },
    scale: { metres: 1.2, height: 1.1 }, unplaced: 'free',
    foundation: [levelBands, valueAxis('line', { decades: true, minor: true, format: 'words' })],
    layers: placementLayers, navigation: plotNavigation,
  },
  {
    id: 'ulam', label: 'Ulam spiral',
    space: {
      system: 'cartesian',
      x: { property: 'ulamX', domain: SPIRAL_CELLS, range: [-568, 568], constraint: 'pin', label: 'Ulam spiral column' },
      y: flatAt('value'),
      z: { property: 'ulamZ', domain: SPIRAL_CELLS, range: [568, -568], constraint: 'pin', label: 'Ulam spiral row' },
    },
    scale: { metres: 1.2, height: 1 },
    foundation: [{ id: 'cells', label: 'Every ten cells', hint: 'The spiral\'s square grid, a line every ten cells from 1 at the centre', primitive: 'grid', generate: { step: 80, through: 'origin' }, style: { color: 'ground.grid', opacity: 0.35 } }],
    layers: ulamLayers, navigation: plotNavigation,
  },
  {
    id: 'prime-count', label: 'Prime count',
    space: {
      system: 'cartesian', x: LINEAR_VALUE,
      y: { property: 'primes', domain: [0, 2500], range: [-200, 200], constraint: 'pin', label: 'Primes up to it' },
      z: flatAt('value'),
    },
    foundation: [
      valueAxis('line', { step: 2000, minor: true }),
      { id: 'count', label: 'Prime count', hint: 'How many primes there are up to each number', primitive: 'axis', generate: { axis: 'y', ticks: { step: 500 } }, style: { color: 'ground.line', opacity: 0.7 } },
      { id: 'estimate', label: 'The estimate n / ln n', hint: 'The prime number theorem\'s estimate of the count, drawn as ground; each number sits above it by its departure', primitive: 'lines', asset: 'curve-x-over-ln-x', generate: { on: ['x', 'y'] }, style: { color: 'ground.line', opacity: 0.8, dashed: true } },
    ],
    layers: placementLayers, navigation: plotNavigation,
  },
  {
    id: 'departure', label: 'Prime count against its estimate',
    space: {
      system: 'cartesian', x: LINEAR_VALUE,
      y: { property: 'departure', domain: [-50, 250], range: [-70, 350], constraint: 'pin', label: 'Primes up to it, less n / ln n' },
      z: flatAt('value'),
    },
    foundation: [
      { ...valueAxis('line', { step: 2000, minor: true }, 'origin'), label: 'The estimate n / ln n', hint: 'Height 0 is the estimate itself; each number sits above or below it by how far the count departs from it' },
      { id: 'departure', label: 'Departure', hint: 'How far the prime count is above the estimate n / ln n', primitive: 'axis', generate: { axis: 'y', ticks: { step: 50 } }, style: { color: 'ground.line', opacity: 0.7 } },
    ],
    layers: placementLayers, navigation: plotNavigation,
  },
]

export const FACTOR: Intent = {
  intent: 'factor', label: 'Factor', target: 'node', effect: 'read', result: 'details',
  description: 'The number\'s factorisation, divisors, divisor sum, totient, and where it sits in this graph',
}
