export type SiteKind = 'RawSupplier' | 'ComponentSupplier' | 'Supplier' | 'Plant' | 'Hub' | 'DC' | 'Store'

export type Tier = 'raw' | 't2' | 't1' | 'plant' | 'hub' | 'dc' | 'store'

export const TIERS: Tier[] = ['raw', 't2', 't1', 'plant', 'hub', 'dc', 'store']

export const TIER_OF: Record<SiteKind, Tier> = {
  RawSupplier: 'raw', ComponentSupplier: 't2', Supplier: 't1', Plant: 'plant', Hub: 'hub', DC: 'dc', Store: 'store',
}

export type SiteHealth = 'ok' | 'at-risk' | 'disrupted' | 'closed'

export type Mode = 'sea' | 'air' | 'road'

export type LaneKind = 'supplies' | 'ships-via' | 'lane' | 'serves' | 'replenishes'

export type RegionKey = 'europe' | 'north-america' | 'latin-america' | 'east-asia' | 'south-asia' | 'mena' | 'africa'

export const REGIONS: Record<RegionKey, string> = {
  'europe': 'Europe & Central Asia',
  'north-america': 'North America',
  'latin-america': 'Latin America & Caribbean',
  'east-asia': 'East Asia & Pacific',
  'south-asia': 'South Asia',
  'mena': 'Middle East & North Africa',
  'africa': 'Sub-Saharan Africa',
}

export const REGION_KEYS = Object.keys(REGIONS) as RegionKey[]

export type Scale = 'small' | 'medium' | 'large' | 'xl'

export interface Place {
  name: string
  country: string
  region: RegionKey
  lat: number
  lon: number
  population: number
}

export interface Site {
  id: string
  kind: SiteKind
  name: string
  place: Place
  mode?: 'sea' | 'air'
  // Hubs the storylines and operator controls may name.
  guaranteed: boolean
  singleSource: boolean
  // Stores: base demand per day. DCs: the demand of the stores they serve first. Others: planned throughput per day.
  dailyDemand: number
  capacityPerDay: number
  revenuePerDay: number
  targetDays: number
  // Mean transit of inbound lanes, in days; an order covers it as well as the target stock.
  leadDays: number
  alternateHub?: string
  stock: number
  // Plants: days of components on hand.
  buffer: number
  // Share of planned inputs arriving, and of planned output leaving, 0 to 1.
  input: number
  output: number
  throughput: number
  revenueAtRisk: number
  health: SiteHealth
  failed: boolean
  closed: boolean
  outOfStock: boolean
}

export interface Lane {
  id: string
  source: string
  target: string
  kind: LaneKind
  mode: Mode
  transitHours: number
  capacityPerDay: number
  plan: number
  // Set on a reroute lane: the closed hub it stands in for.
  temporaryFor?: string
  // Goods in transit, one slot per simulation step; the slot at `head` arrives next.
  pipeline: number[]
  head: number
  inTransit: number
  // Units per day over the last step, and the units shipped in the step being worked out.
  flow: number
  next: number
  // Share of the last step's request the lane carried, for lanes that serve DCs.
  fill: number
}

export type DisruptionKind = 'closeHub' | 'failSupplier' | 'demandSpike'

export interface Disruption {
  kind: DisruptionKind
  target: string
  factor: number
  from: number
}

export interface SupplyWorld {
  scale: Scale
  seed: number
  sites: Map<string, Site>
  byKind: Record<SiteKind, Site[]>
  lanes: Map<string, Lane>
  outOf: Map<string, string[]>
  into: Map<string, string[]>
  simMs: number
  // Simulation time not yet stepped.
  pendingMs: number
  disruptions: Disruption[]
  // Closed hubs whose DCs already have reroute lanes.
  rerouted: Set<string>
  phase: string
  // Running totals over DCs and stores, for checking that stock is conserved.
  totals: { inbound: number, consumed: number }
}

export const STEP_HOURS: number = 1

export const STEP_MS: number = STEP_HOURS * 3_600_000

export const laneId = (source: string, target: string): string => `${source}>${target}`

export const isTemporary = (lane: Lane): boolean => lane.temporaryFor !== undefined

export const siteKey = (id: string): string => id.slice(id.indexOf(':') + 1)

// A spike builds over two days rather than landing at once.
export const SPIKE_RAMP_MS: number = 48 * 3_600_000

export const demandFactor = (world: SupplyWorld, region: RegionKey): number =>
  world.disruptions.filter((d) => d.kind === 'demandSpike' && d.target === region)
    .reduce((factor, d) => factor * (1 + (d.factor - 1) * Math.min(1, (world.simMs - d.from) / SPIKE_RAMP_MS)), 1)

export const currentDemand = (world: SupplyWorld, site: Site): number => site.dailyDemand * demandFactor(world, site.place.region)

export const coverDays = (world: SupplyWorld, site: Site): number => {
  const demand = currentDemand(world, site)
  return demand > 0 ? site.stock / demand : 0
}

export const lanesInto = (world: SupplyWorld, id: string): Lane[] => (world.into.get(id) ?? []).map((lane) => world.lanes.get(lane) as Lane)

export const lanesOutOf = (world: SupplyWorld, id: string): Lane[] => (world.outOf.get(id) ?? []).map((lane) => world.lanes.get(lane) as Lane)

export const addLane = (world: SupplyWorld, lane: Lane): void => {
  world.lanes.set(lane.id, lane)
  world.outOf.set(lane.source, [...(world.outOf.get(lane.source) ?? []), lane.id])
  world.into.set(lane.target, [...(world.into.get(lane.target) ?? []), lane.id])
}

export const removeLane = (world: SupplyWorld, id: string): Lane | undefined => {
  const lane = world.lanes.get(id)
  if (!lane) { return undefined }
  world.lanes.delete(id)
  world.outOf.set(lane.source, (world.outOf.get(lane.source) ?? []).filter((other) => other !== id))
  world.into.set(lane.target, (world.into.get(lane.target) ?? []).filter((other) => other !== id))
  return lane
}

// Lanes whose goods are counted as stock; the others only carry flow for the picture.
export const TRACKED: LaneKind[] = ['serves', 'replenishes']

export const makeLane = (source: string, target: string, kind: LaneKind, mode: Mode, transitHours: number, capacityPerDay: number, flowPerDay: number = 0): Lane => {
  const slots = Math.max(1, Math.round(transitHours / STEP_HOURS))
  const perStep = flowPerDay * STEP_HOURS / 24
  const tracked = TRACKED.includes(kind)
  return {
    id: laneId(source, target), source, target, kind, mode, transitHours: Math.round(transitHours), capacityPerDay, plan: flowPerDay,
    pipeline: tracked ? new Array<number>(slots).fill(perStep) : [], head: 0, inTransit: tracked ? perStep * slots : 0, flow: flowPerDay, next: 0, fill: 1,
  }
}

export type DomainEvent =
  | { type: 'HealthChanged', site: string, from: SiteHealth, to: SiteHealth }
  | { type: 'StockedOut', site: string }
  | { type: 'HubClosed' | 'HubReopened', site: string }
  | { type: 'SupplierFailed' | 'SupplierRestored', site: string }
  | { type: 'DemandSpiked' | 'DemandEased', region: RegionKey, factor: number }
  | { type: 'LaneDelayed', lane: string, hours: number }
  | { type: 'LaneAdded', lane: string }
  | { type: 'LaneRemoved', source: string, target: string }
  | { type: 'ExpediteStarted', lane: string }
  | { type: 'PhaseChanged', phase: string }
