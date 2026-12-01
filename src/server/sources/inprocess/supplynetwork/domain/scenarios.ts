import { DomainEvent, Lane, REGIONS, RegionKey, Site, SupplyWorld, isTemporary, removeLane } from './model'

export type SupplierRef = 'largestSingleSource' | string

export type HubRef = 'busiest' | string

export type Step =
  | { at: number, do: 'closeHub' | 'reopenHub', hub: HubRef }
  | { at: number, do: 'failSupplier' | 'restoreSupplier', supplier: SupplierRef, region?: RegionKey }
  | { at: number, do: 'demandSpike', region: RegionKey, factor: number }
  | { at: number, do: 'endSpike', region: RegionKey }
  | { at: number, do: 'recoverAll' }

export interface Storyline {
  label: string
  // Simulation hours after which the storyline starts again; steps are hours from each start.
  loopHours?: number
  steps: Step[]
}

export const SCENARIO_IDS = ['tour', 'steady', 'port-closure', 'supplier-failure', 'demand-spike'] as const

export type ScenarioId = typeof SCENARIO_IDS[number]

export const SPIKE_FACTOR: number = 1.7

const PORT_CLOSURE: Step[] = [{ at: 12, do: 'closeHub', hub: 'busiest' }, { at: 180, do: 'reopenHub', hub: 'busiest' }]

const SUPPLIER_FAILURE: Step[] = [
  { at: 12, do: 'failSupplier', supplier: 'largestSingleSource', region: 'east-asia' },
  { at: 228, do: 'restoreSupplier', supplier: 'largestSingleSource', region: 'east-asia' },
]

const DEMAND_SPIKE: Step[] = [{ at: 12, do: 'demandSpike', region: 'europe', factor: SPIKE_FACTOR }, { at: 132, do: 'endSpike', region: 'europe' }]

const PORT_HOURS = 312, SUPPLIER_HOURS = 360, DEMAND_HOURS = 240

const after = (offset: number, steps: Step[]): Step[] => steps.map((step) => ({ ...step, at: step.at + offset }))

export const SCENARIOS: Record<ScenarioId, Storyline> = {
  'tour': {
    label: 'Tour: a port closes, a supplier fails, demand spikes',
    loopHours: PORT_HOURS + SUPPLIER_HOURS + DEMAND_HOURS,
    steps: [...PORT_CLOSURE, { at: PORT_HOURS - 1, do: 'recoverAll' }, ...after(PORT_HOURS, SUPPLIER_FAILURE), { at: PORT_HOURS + SUPPLIER_HOURS - 1, do: 'recoverAll' },
      ...after(PORT_HOURS + SUPPLIER_HOURS, DEMAND_SPIKE), { at: PORT_HOURS + SUPPLIER_HOURS + DEMAND_HOURS - 1, do: 'recoverAll' }],
  },
  'steady': { label: 'Steady state', steps: [] },
  'port-closure': { label: 'A port closes', loopHours: PORT_HOURS, steps: [...PORT_CLOSURE, { at: PORT_HOURS - 1, do: 'recoverAll' }] },
  'supplier-failure': { label: 'A sole-source supplier fails', loopHours: SUPPLIER_HOURS, steps: [...SUPPLIER_FAILURE, { at: SUPPLIER_HOURS - 1, do: 'recoverAll' }] },
  'demand-spike': { label: 'Demand spikes in Europe', loopHours: DEMAND_HOURS, steps: [...DEMAND_SPIKE, { at: DEMAND_HOURS - 1, do: 'recoverAll' }] },
}

/**
 * dueSteps
 *
 * @description The storyline's steps whose time falls after `fromMs` and up to `toMs` of simulation time, in order,
 *              repeating every `loopHours` when the storyline loops.
 */

export const dueSteps = (story: Storyline, fromMs: number, toMs: number): Step[] => {
  const from = fromMs / 3_600_000, to = toMs / 3_600_000
  if (!story.loopHours) { return story.steps.filter((step) => step.at > from && step.at <= to) }
  const loop = story.loopHours, out: Step[] = []
  for (let k = Math.max(0, Math.floor(from / loop)); k <= Math.floor(to / loop); k++) {
    story.steps.forEach((step) => {
      const at = step.at + k * loop
      if (at > from && at <= to) { out.push(step) }
    })
  }
  return out
}

// The named hub with the most demand that depends on it alone; a DC it shares with another hub counts a quarter.
export const resolveHub = (world: SupplyWorld, ref: HubRef): Site | undefined => {
  if (ref !== 'busiest') {
    const found = world.sites.get(`Hub:${ref}`)
    return found?.kind === 'Hub' ? found : undefined
  }
  const regular = (ids: string[] | undefined): Lane[] => (ids ?? []).map((id) => world.lanes.get(id) as Lane).filter((lane) => lane.kind === 'serves' && !isTemporary(lane))
  const score = (hub: Site): number => regular(world.outOf.get(hub.id)).reduce((sum, lane) => {
    const dc = world.sites.get(lane.target) as Site
    return sum + dc.dailyDemand * (regular(world.into.get(dc.id)).length === 1 ? 1 : 0.25)
  }, 0)
  return world.byKind.Hub.filter((hub) => hub.guaranteed).sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id))[0]
}

const suppliersOf = (world: SupplyWorld): Site[] => [...world.byKind.Supplier, ...world.byKind.ComponentSupplier, ...world.byKind.RawSupplier]

// The sole-source supplier whose loss reaches plants soonest: tier 1 first, then by number of customers.
export const resolveSupplier = (world: SupplyWorld, ref: SupplierRef, region?: RegionKey): Site | undefined => {
  if (ref !== 'largestSingleSource') {
    const found = world.sites.get(ref)
    return found && ['RawSupplier', 'ComponentSupplier', 'Supplier'].includes(found.kind) ? found : undefined
  }
  const customers = (s: Site): number => (world.outOf.get(s.id) ?? []).length
  const score = (s: Site): number => (s.kind === 'Supplier' ? 1000 : 0) + customers(s)
  const candidates = suppliersOf(world).filter((s) => !region || s.place.region === region)
  const pool = candidates.some((s) => s.singleSource) ? candidates.filter((s) => s.singleSource) : candidates
  return [...pool].sort((a, b) => score(b) - score(a) || a.id.localeCompare(b.id))[0]
}

const phase = (world: SupplyWorld, text: string, events: DomainEvent[]): void => {
  world.phase = text
  events.push({ type: 'PhaseChanged', phase: text })
}

export interface StepOutcome {
  events: DomainEvent[]
  // What happened, for the operator; undefined when the step changed nothing.
  text?: string
}

const closeHub = (world: SupplyWorld, hub: Site | undefined): StepOutcome => {
  if (!hub || hub.closed) { return { events: [] } }
  const events: DomainEvent[] = []
  hub.closed = true
  world.disruptions.push({ kind: 'closeHub', target: hub.id, factor: 0, from: world.simMs })
  events.push({ type: 'HealthChanged', site: hub.id, from: hub.health, to: 'closed' }, { type: 'HubClosed', site: hub.id })
  hub.health = 'closed'
  phase(world, `${hub.name} closed`, events)
  return { events, text: `closed ${hub.name}` }
}

const reopenHub = (world: SupplyWorld, hub: Site | undefined): StepOutcome => {
  if (!hub || !hub.closed) { return { events: [] } }
  const id = hub.id
  const events: DomainEvent[] = []
  hub.closed = false
  world.disruptions = world.disruptions.filter((d) => !(d.kind === 'closeHub' && d.target === id))
  world.rerouted.delete(id)
  ;[...world.lanes.values()].filter((lane) => lane.temporaryFor === id).forEach((lane) => {
    // Goods already on a reroute lane still arrive.
    const dc = world.sites.get(lane.target) as Site
    dc.stock += lane.inTransit
    removeLane(world, lane.id)
    events.push({ type: 'LaneRemoved', source: lane.source, target: lane.target })
  })
  events.push({ type: 'HealthChanged', site: hub.id, from: hub.health, to: 'ok' }, { type: 'HubReopened', site: hub.id })
  hub.health = 'ok'
  phase(world, `${hub.name} reopened; recovering`, events)
  return { events, text: `reopened ${hub.name}` }
}

const failSupplier = (world: SupplyWorld, supplier: Site | undefined): StepOutcome => {
  if (!supplier || supplier.failed) { return { events: [] } }
  const events: DomainEvent[] = []
  supplier.failed = true
  world.disruptions.push({ kind: 'failSupplier', target: supplier.id, factor: 0, from: world.simMs })
  events.push({ type: 'SupplierFailed', site: supplier.id })
  phase(world, `${supplier.name} failed`, events)
  return { events, text: `failed ${supplier.name}` }
}

const restoreSupplier = (world: SupplyWorld, supplier: Site | undefined): StepOutcome => {
  if (!supplier || !supplier.failed) { return { events: [] } }
  const events: DomainEvent[] = []
  supplier.failed = false
  world.disruptions = world.disruptions.filter((d) => !(d.kind === 'failSupplier' && d.target === supplier.id))
  events.push({ type: 'SupplierRestored', site: supplier.id })
  phase(world, `${supplier.name} restored; recovering`, events)
  return { events, text: `restored ${supplier.name}` }
}

const demandSpike = (world: SupplyWorld, region: RegionKey, factor: number): StepOutcome => {
  if (world.disruptions.some((d) => d.kind === 'demandSpike' && d.target === region)) { return { events: [] } }
  const events: DomainEvent[] = []
  world.disruptions.push({ kind: 'demandSpike', target: region, factor, from: world.simMs })
  events.push({ type: 'DemandSpiked', region, factor })
  phase(world, `Demand spike in ${REGIONS[region]}`, events)
  return { events, text: `started a demand spike in ${REGIONS[region]}` }
}

const endSpike = (world: SupplyWorld, region: RegionKey): StepOutcome => {
  if (!world.disruptions.some((d) => d.kind === 'demandSpike' && d.target === region)) { return { events: [] } }
  const events: DomainEvent[] = []
  world.disruptions = world.disruptions.filter((d) => !(d.kind === 'demandSpike' && d.target === region))
  events.push({ type: 'DemandEased', region, factor: 1 })
  phase(world, 'Demand back to normal', events)
  return { events, text: `ended the demand spike in ${REGIONS[region]}` }
}

const recoverAll = (world: SupplyWorld): StepOutcome => {
  const outcomes = [...world.disruptions].map((d) =>
    d.kind === 'closeHub' ? reopenHub(world, world.sites.get(d.target))
      : d.kind === 'failSupplier' ? restoreSupplier(world, world.sites.get(d.target))
        : endSpike(world, d.target as RegionKey))
  const events = outcomes.flatMap((outcome) => outcome.events)
  const changed = outcomes.some((outcome) => outcome.text)
  if (world.phase !== 'Steady state') { phase(world, changed ? 'Recovered; back to steady state' : 'Steady state', events) }
  return { events, ...(changed ? { text: 'recovered everything' } : {}) }
}

/**
 * applyStep
 *
 * @description Applies one storyline step or operator control to the world now. A step that would change nothing,
 *              such as closing a hub already closed, does nothing.
 */

export const applyStep = (world: SupplyWorld, step: Step): StepOutcome => {
  switch (step.do) {
    case 'closeHub': return closeHub(world, resolveHub(world, step.hub))
    case 'reopenHub': return reopenHub(world, resolveHub(world, step.hub))
    case 'failSupplier': return failSupplier(world, resolveSupplier(world, step.supplier, step.region))
    case 'restoreSupplier': return restoreSupplier(world, resolveSupplier(world, step.supplier, step.region))
    case 'demandSpike': return demandSpike(world, step.region, step.factor)
    case 'endSpike': return endSpike(world, step.region)
    case 'recoverAll': return recoverAll(world)
  }
}
