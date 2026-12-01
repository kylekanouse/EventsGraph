import { ActionDescriptor, EncodingProfile, ManifestContext, ParamsSchema, ViewSpec } from '../../../../contract'
import { ControlDescriptor } from '../../OracleAdapter'
import { REGIONS, REGION_KEYS, TIERS } from './domain/model'
import { MAKING_REGIONS } from './domain/network'
import { SCENARIOS, SCENARIO_IDS } from './domain/scenarios'
import { ROUTINE_KINDS } from './adapter/emitter'

export const CONTEXT_ID: string = 'supply-live'

export const CREDITS: string[] = [
  'Synthetic data: Events Graph demo (illustrative, not real companies)',
  'Places and ports: Natural Earth (public domain)',
]

export const SCALE_VALUES = ['small', 'medium', 'large', 'xl'] as const

export const params: ParamsSchema = {
  type: 'object',
  properties: {
    scale: {
      type: 'string', title: 'Size', enum: [...SCALE_VALUES], default: 'medium',
      description: 'About 1,850, 5,000, 10,000 or 18,000 sites. Large and xl are for desktops and are not yet measured on one.',
    },
    scenario: { type: 'string', title: 'Story', enum: [...SCENARIO_IDS], default: 'tour', description: SCENARIO_IDS.map((id) => `${id}: ${SCENARIOS[id].label}`).join('; ') },
    seed: { type: 'integer', title: 'World no.', minimum: 1, maximum: 9999, default: 1 },
  },
}

const SITE_KINDS = ['RawSupplier', 'ComponentSupplier', 'Supplier', 'Plant', 'Hub', 'DC', 'Store']

export const fields: NonNullable<ManifestContext['fields']> = {
  node: [
    { key: 'status', label: 'Health', role: 'health', health: { 'ok': 'ok', 'at-risk': 'warning', 'disrupted': 'critical', 'closed': 'inactive' } },
    { key: 'risk', label: 'Risk level', type: 'number', role: 'hidden' },
    { key: 'tier', label: 'Tier', role: 'position' },
    { key: 'lat', label: 'Latitude', type: 'number', role: 'position' },
    { key: 'lon', label: 'Longitude', type: 'number', role: 'position' },
    { key: 'region', label: 'Region', role: 'group' },
    { key: 'country', label: 'Country', role: 'secondary' },
    { key: 'coverDays', label: 'Stock cover', type: 'number', unit: 'days', role: 'primary' },
    { key: 'revenuePerDay', label: 'Revenue per day', type: 'number', role: 'secondary' },
    { key: 'revenueAtRisk', label: 'Revenue at risk per day', type: 'number', role: 'primary' },
    { key: 'throughput', label: 'Throughput', type: 'number', unit: 'pallets/day', role: 'secondary' },
    { key: 'singleSource', label: 'Sole source', type: 'boolean', role: 'detail' },
    { key: 'mode', label: 'Mode', role: 'detail' },
    { key: 'simTime', label: 'Simulated time', type: 'time', role: 'primary' },
    { key: 'phase', label: 'Now', role: 'primary' },
    { key: 'scenario', label: 'Storyline', role: 'secondary' },
    { key: 'synthetic', label: 'Synthetic data', type: 'boolean', role: 'hidden' },
  ],
  link: [
    { key: 'mode', label: 'Mode', role: 'detail' },
    { key: 'transitHours', label: 'Transit', type: 'number', unit: 'h' },
    { key: 'temporary', label: 'Temporary reroute', type: 'boolean' },
  ],
  activity: [
    { key: 'volume', label: 'Volume', type: 'number', unit: 'pallets' },
    { key: 'hours', label: 'Delay', type: 'number', unit: 'h' },
  ],
}

// Routine flow is capped in the event log, which leaves room for the exceptions that tell the story.
const ROUTINE_RETAIN = { count: 60 }

export const kinds: NonNullable<ManifestContext['kinds']> = {
  node: [
    { kind: 'RawSupplier', label: 'Raw-material supplier', plural: 'Raw-material suppliers' },
    { kind: 'ComponentSupplier', label: 'Component supplier', plural: 'Component suppliers' },
    { kind: 'Supplier', label: 'Tier-1 supplier', plural: 'Tier-1 suppliers' },
    { kind: 'Plant', label: 'Plant', plural: 'Plants' },
    { kind: 'Hub', label: 'Port or airport', plural: 'Ports and airports' },
    { kind: 'DC', label: 'Distribution centre', plural: 'Distribution centres' },
    { kind: 'Store', label: 'Store', plural: 'Stores' },
    { kind: 'Scenario', label: 'Scenario clock', hidden: true },
  ],
  link: [
    { kind: 'supplies', label: 'supplies', inverseLabel: 'supplied by' },
    { kind: 'ships-via', label: 'ships via', inverseLabel: 'handles goods from' },
    { kind: 'lane', label: 'shipping lane to', inverseLabel: 'shipping lane from' },
    { kind: 'serves', label: 'serves', inverseLabel: 'served by' },
    { kind: 'replenishes', label: 'replenishes', inverseLabel: 'replenished by' },
  ],
  activity: [
    ...ROUTINE_KINDS.map((kind) => ({ kind, label: kind, outcome: 'ok' as const, retain: ROUTINE_RETAIN })),
    { kind: 'Expedite', label: 'Expedite', outcome: 'warning' },
    { kind: 'Delay', label: 'Delay', outcome: 'warning' },
    { kind: 'StockOut', label: 'Stock-out', outcome: 'error' },
    { kind: 'HubClosed', label: 'Hub closed', outcome: 'error' },
    { kind: 'HubReopened', label: 'Hub reopened', outcome: 'ok' },
    { kind: 'SupplierFailed', label: 'Supplier failed', outcome: 'error' },
    { kind: 'SupplierRestored', label: 'Supplier restored', outcome: 'ok' },
    { kind: 'DemandSpike', label: 'Demand spike', outcome: 'warning' },
    { kind: 'DemandEased', label: 'Demand eased', outcome: 'ok' },
  ],
}

// The audio files are the ones already in public/assets/audio.
export const encoding: EncodingProfile = {
  nodes: [
    { match: { kind: 'RawSupplier' }, color: '#8b9bb4', size: 2.5, emphasis: 0.1, charge: -20 },
    { match: { kind: 'ComponentSupplier' }, color: '#58a6ff', size: 3, emphasis: 0.1, charge: -20 },
    {
      match: { kind: 'Supplier' }, color: '#bc8cff', size: { from: 'attrs.throughput', scale: 'log', domain: [10, 2000], range: [3, 8] },
      emphasis: { from: 'attrs.throughput', scale: 'log', domain: [10, 2000], range: [0.1, 0.8] }, charge: -30,
    },
    {
      match: { kind: 'Plant' }, color: '#f0883e', size: { from: 'attrs.throughput', scale: 'log', domain: [200, 8000], range: [5, 12] },
      emphasis: { from: 'attrs.throughput', scale: 'log', domain: [200, 8000], range: [0.8, 2.5] }, charge: -80,
    },
    {
      match: { kind: 'Hub' }, color: '#f0f6fc', size: { from: 'attrs.throughput', scale: 'log', domain: [50, 10000], range: [4, 14] },
      emphasis: { from: 'attrs.throughput', scale: 'log', domain: [50, 10000], range: [1, 4] }, charge: -120,
    },
    {
      match: { kind: 'DC' }, color: '#39c5cf', size: { from: 'attrs.revenuePerDay', scale: 'log', domain: [5e4, 5e6], range: [4, 11] },
      emphasis: { from: 'attrs.revenuePerDay', scale: 'log', domain: [5e4, 5e6], range: [0.5, 2.5] }, charge: -80,
    },
    {
      match: { kind: 'Store' }, color: '#3fb950', size: 2.5,
      emphasis: { from: 'attrs.revenuePerDay', scale: 'log', domain: [3000, 30000], range: [0.05, 0.4] }, charge: -10,
    },
    { match: { kind: 'Scenario' }, color: '#6e7681', size: 3 },
  ],
  links: [
    { match: { kind: 'supplies' }, color: '#6e40c9', distance: 40 },
    { match: { kind: 'ships-via' }, color: '#d18616', distance: 60 },
    { match: { kind: 'lane' }, color: '#c9d1d9', distance: 140 },
    { match: { kind: 'serves' }, color: '#2f9e9e', distance: 60 },
    { match: { kind: 'replenishes' }, color: '#2ea043', distance: 15 },
  ],
  activities: [
    { match: { kind: 'Delivery' }, particle: { color: '#bc8cff', width: 1.5, speed: 0.01 } },
    { match: { kind: 'Shipment' }, particle: { color: '#f0f6fc', width: 2, speed: 0.006 } },
    { match: { kind: 'Replenishment' }, particle: { color: '#56d364', width: 1.5, speed: 0.02 } },
    { match: { kind: 'Expedite' }, particle: { color: '#ffd33d', width: 3, speed: 0.03 } },
    { match: { kind: 'Delay' }, particle: { color: '#d29922', width: 2.5, speed: 0.003 } },
    { match: { kind: 'StockOut' }, pulse: { color: '#f85149', scale: 2, decayMs: 1500 }, sound: { url: './assets/audio/explosion.ogg', volume: 0.1 } },
    { match: { kind: 'HubClosed' }, pulse: { color: '#f85149', scale: 5, decayMs: 4000 }, sound: { url: './assets/audio/explosion.ogg', volume: 0.5 } },
    { match: { kind: 'HubReopened' }, pulse: { color: '#3fb950', scale: 4, decayMs: 3000 }, sound: { url: './assets/audio/ping_pong.mp3', volume: 0.4 } },
    { match: { kind: 'SupplierFailed' }, pulse: { color: '#f85149', scale: 4, decayMs: 3500 } },
    { match: { kind: 'SupplierRestored' }, pulse: { color: '#3fb950', scale: 3, decayMs: 3000 } },
  ],
}

const typeLayers = SITE_KINDS.map((kind) => ({
  id: `type:${kind}`,
  attribution: CREDITS,
  ...(kind === 'Store' || kind === 'DC' ? { filter: { property: 'risk', label: 'Show from risk level (1 at risk, 2 disrupted)', domain: [0, 2] as [number, number], step: 1 } } : {}),
}))

const regionLayers = REGION_KEYS.map((region) => ({
  id: `stores:${region}`, label: REGIONS[region], parent: 'type:Store', select: { type: 'Store', where: { region } },
}))

const relationLayers = [
  { id: 'relation:supplies', label: 'Supplies' },
  { id: 'relation:ships-via', label: 'Ships via' },
  { id: 'relation:lane', label: 'Shipping lanes' },
  { id: 'relation:serves', label: 'Hub serves DC' },
  { id: 'relation:replenishes', label: 'DC replenishes store' },
]

const hulls = { id: 'regions', label: 'Region hulls', hint: 'sites in the same region', band: 'derived' as const, derive: 'hull' as const, group: 'region', select: { type: SITE_KINDS }, style: { opacity: 0.35 }, visible: false }

const mapFoundation: ViewSpec['foundation'] = [
  { id: 'coastlines', label: 'Coastlines', primitive: 'lines', asset: 'ne-110m-coastlines', style: { color: '#e6eef7', opacity: 0.9 } },
  { id: 'borders', label: 'Country borders', primitive: 'lines', asset: 'ne-110m-borders', style: { color: '#c8d2dc', opacity: 0.45 } },
  { id: 'land', label: 'Land', primitive: 'areas', asset: 'ne-110m-land', style: { color: '#3f6b4a', opacity: 0.3 } },
  { id: 'graticule', label: 'Graticule 30°', primitive: 'grid', generate: { step: 30 }, style: { color: '#30363d', opacity: 0.5 } },
  { id: 'surface', label: 'Surface', primitive: 'surface', style: { color: '#0d2033', opacity: 0.55 } },
]

const spherical = (projection: 'table' | 'globe'): ViewSpec['space'] => ({ system: 'spherical', projection, lat: { property: 'lat' }, lon: { property: 'lon' }, centreLon: 20 })

const TIER_LABELS = ['Raw materials', 'Tier 2', 'Tier 1', 'Plants', 'Ports and airports', 'DCs', 'Stores']

export const views: ViewSpec[] = [
  {
    id: 'map', label: 'Map', space: spherical('table'), scale: { metres: 1.5, height: 1 }, foundation: mapFoundation,
    layers: [...typeLayers, ...regionLayers, ...relationLayers], navigation: { desktop: 'orbit', headset: 'grab' },
  },
  {
    id: 'globe', label: 'Globe', space: spherical('globe'), scale: { metres: 1.5, height: 1.2 }, foundation: mapFoundation,
    layers: [...typeLayers, ...regionLayers, ...relationLayers], navigation: { desktop: 'orbit', headset: 'grab' },
  },
  {
    id: 'tiers', label: 'Tiers',
    space: { system: 'cartesian', y: { property: 'tier', scale: 'ordinal', order: [...TIERS], range: [-150, 150], constraint: 'pin', label: 'Raw materials to shelf' } },
    scale: { metres: 1.2, height: 1.1 }, home: { desktop: { position: [0, 260, 640], target: [0, 0, 0] } }, unplaced: 'free',
    foundation: [{ id: 'tiers', label: 'Tier floors', primitive: 'bands', generate: { axis: 'y', values: [...TIERS], labels: TIER_LABELS }, style: { color: '#6e7681', opacity: 0.45 } }],
    layers: [...typeLayers, ...regionLayers, ...relationLayers, hulls], navigation: { desktop: 'fly', headset: 'grab' },
  },
  {
    id: 'network', label: 'Network', space: { system: 'cartesian' }, unplaced: 'free',
    layers: [...typeLayers, ...regionLayers, ...relationLayers, hulls], navigation: { desktop: 'fly', headset: 'grab' },
  },
]

export const DESCRIBE: ActionDescriptor = { id: 'describe', label: 'Details', target: 'node', effect: 'read', result: 'details' }

export const IMPACT: ActionDescriptor = {
  id: 'impact', label: 'Impact', target: 'node', effect: 'read', result: 'details',
  description: 'What depends on this site, how much of it is in trouble, when the first stock runs out, and the revenue at risk',
}

export const controls = (hubs: string[]): ControlDescriptor[] => [
  { id: 'closeHub', label: 'Close a hub', params: { type: 'object', properties: { hub: { type: 'string', title: 'Hub', enum: hubs } }, required: ['hub'] } },
  { id: 'reopenHub', label: 'Reopen a hub', params: { type: 'object', properties: { hub: { type: 'string', title: 'Hub', enum: hubs } }, required: ['hub'] } },
  {
    id: 'failSupplier', label: 'Fail the largest sole-source supplier', description: 'In a region that makes things',
    params: { type: 'object', properties: { region: { type: 'string', title: 'Region', enum: MAKING_REGIONS } }, required: ['region'] },
  },
  { id: 'demandSpike', label: 'Demand spike', params: { type: 'object', properties: { region: { type: 'string', title: 'Region', enum: REGION_KEYS } }, required: ['region'] } },
  { id: 'recoverAll', label: 'Recover everything', description: 'Reopen hubs, restore suppliers and end demand spikes in every running world' },
]
