import { km } from './places'
import { PLANT_BUFFER_MAX, laneTransit } from './network'
import {
  DomainEvent, Lane, STEP_HOURS, STEP_MS, Site, SiteHealth, SupplyWorld, addLane, coverDays, currentDemand, isTemporary, laneId, lanesInto,
  lanesOutOf, makeLane,
} from './model'

// Cover thresholds in days. A site recovers only past the higher figure, so it does not flicker at the line.
export const COVER_RULES: Record<'Store' | 'DC', { atRisk: number, okAgain: number, disrupted: number, riskAgain: number }> = {
  Store: { atRisk: 1.25, okAgain: 1.75, disrupted: 0.4, riskAgain: 0.8 },
  DC: { atRisk: 1.5, okAgain: 2, disrupted: 0.5, riskAgain: 1 },
}

const SUPPLY_RULES = { atRisk: 0.6, okAgain: 0.75, disrupted: 0.4 }

export const REROUTE_AFTER_HOURS: number = 48

export const REROUTE_CAPACITY: number = 0.25

const EMPTY: number = 1e-6

const DAY_FRACTION: number = STEP_HOURS / 24

const mean = (values: number[]): number => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0

const site = (world: SupplyWorld, id: string): Site => world.sites.get(id) as Site

export const coverHealth = (kind: 'Store' | 'DC', previous: SiteHealth, cover: number, empty: boolean): SiteHealth => {
  const rule = COVER_RULES[kind]
  if (empty || cover < rule.disrupted) { return 'disrupted' }
  if (previous === 'disrupted' && cover < rule.riskAgain) { return 'disrupted' }
  if (cover < rule.atRisk) { return 'at-risk' }
  if (previous !== 'ok' && cover < rule.okAgain) { return 'at-risk' }
  return 'ok'
}

const shareHealth = (previous: SiteHealth, share: number, disruptedBelow?: number): SiteHealth => {
  if (disruptedBelow !== undefined && share < disruptedBelow) { return 'disrupted' }
  if (share < SUPPLY_RULES.atRisk) { return 'at-risk' }
  if (previous !== 'ok' && share < SUPPLY_RULES.okAgain) { return 'at-risk' }
  return 'ok'
}

const setHealth = (s: Site, next: SiteHealth, events: DomainEvent[]): void => {
  if (s.health === next) { return }
  events.push({ type: 'HealthChanged', site: s.id, from: s.health, to: next })
  s.health = next
}

// Suppliers and plants pass on the share of their inputs that arrives; a failed supplier passes on nothing, and a
// sole-source supplier's loss is its customers' loss whatever else arrives. Plants run on a components buffer first.
const upstream = (world: SupplyWorld, events: DomainEvent[]): void => {
  ;(['RawSupplier', 'ComponentSupplier', 'Supplier', 'Plant'] as const).forEach((kind) => world.byKind[kind].forEach((s) => {
    const inbound = lanesInto(world, s.id).filter((lane) => lane.kind === 'supplies')
    const from = inbound.map((lane) => site(world, lane.source))
    const average = mean(from.map((supplier) => supplier.output))
    const sole = from.filter((supplier) => supplier.singleSource).map((supplier) => supplier.output)
    s.input = from.length ? Math.min(average, ...sole) : 1
    inbound.forEach((lane, i) => { lane.flow = from[i].output * s.dailyDemand / inbound.length })
    if (kind === 'Plant') {
      s.buffer = Math.min(PLANT_BUFFER_MAX, Math.max(0, s.buffer + (s.input < 1 ? s.input - 1 : 0.5) * DAY_FRACTION))
      s.output = s.buffer > EMPTY ? 1 : s.input
      setHealth(s, s.output < SUPPLY_RULES.atRisk ? 'disrupted' : shareHealth(s.health === 'disrupted' ? 'at-risk' : s.health, s.input), events)
    } else {
      s.output = s.failed ? 0 : s.input
      setHealth(s, s.failed ? 'disrupted' : shareHealth(s.health === 'disrupted' ? 'at-risk' : s.health, s.input), events)
    }
    s.throughput = s.output * s.dailyDemand
  }))
}

// A hub passes on what the plants shipping through it make, averaged with its open sea and air neighbours'.
const hubs = (world: SupplyWorld, events: DomainEvent[]): void => {
  const own = new Map<string, number | undefined>()
  world.byKind.Hub.forEach((hub) => {
    const plants = lanesInto(world, hub.id).filter((lane) => lane.kind === 'ships-via').map((lane) => site(world, lane.source))
    own.set(hub.id, hub.closed || !plants.length ? undefined : mean(plants.map((plant) => plant.output)))
  })
  world.byKind.Hub.forEach((hub) => {
    const neighbours = [...lanesInto(world, hub.id), ...lanesOutOf(world, hub.id)].filter((lane) => lane.kind === 'lane')
      .map((lane) => own.get(lane.source === hub.id ? lane.target : lane.source))
    const values = [own.get(hub.id), ...neighbours].filter((value): value is number => value !== undefined)
    hub.output = hub.closed ? 0 : values.length ? mean(values) : 1
    hub.input = hub.output
  })
  world.byKind.Plant.forEach((plant) => {
    const via = lanesOutOf(world, plant.id).filter((lane) => lane.kind === 'ships-via')
    via.forEach((lane) => { lane.flow = site(world, lane.target).closed ? 0 : plant.output * plant.dailyDemand / via.length })
  })
  world.lanes.forEach((lane) => {
    if (lane.kind !== 'lane') { return }
    const a = site(world, lane.source), b = site(world, lane.target)
    lane.flow = a.closed || b.closed ? 0 : (a.throughput + b.throughput) * 0.1 * Math.min(a.output, b.output)
  })
  world.byKind.Hub.forEach((hub) => {
    setHealth(hub, hub.closed ? 'closed' : shareHealth(hub.health === 'closed' || hub.health === 'disrupted' ? 'at-risk' : hub.health, hub.output, SUPPLY_RULES.disrupted), events)
  })
}

const tracked = (world: SupplyWorld): Lane[] => [...world.lanes.values()].filter((lane) => lane.pipeline.length)

const arrivals = (lanes: Lane[], world: SupplyWorld): void => lanes.forEach((lane) => {
  const arrived = lane.pipeline[lane.head]
  lane.pipeline[lane.head] = 0
  lane.inTransit -= arrived
  lane.next = 0
  site(world, lane.target).stock += arrived
})

const consumption = (world: SupplyWorld): void => world.byKind.Store.forEach((store) => {
  const used = Math.min(store.stock, currentDemand(world, store) * DAY_FRACTION)
  store.stock -= used
  world.totals.consumed += used
})

const position = (world: SupplyWorld, s: Site): { lanes: Lane[], request: number } => {
  const lanes = lanesInto(world, s.id)
  const held = s.stock + lanes.reduce((sum, lane) => sum + lane.inTransit, 0)
  return { lanes, request: Math.max(0, (s.targetDays + s.leadDays) * s.dailyDemand - held) }
}

// A hub with its full supply can ship two and a half times a lane's plan to clear a backlog; one short of supply
// ships only its share of the plan, or order-up-to requests would grow until any shortfall vanished.
const supplyLimit = (hub: Site, lane: Lane): number => lane.plan * (hub.output >= 0.95 ? 2.5 : hub.output) * DAY_FRACTION

// DCs order up to their target from the hubs that serve them. Each lane carries what the hub's supply and the lane
// allow, and a hub asked for more than its capacity fills every lane by the same share.
const dcOrders = (world: SupplyWorld, events: DomainEvent[]): void => {
  const wanted: Array<{ lane: Lane, share: number, want: number }> = []
  const perHub = new Map<string, number>()
  world.byKind.DC.forEach((dc) => {
    const { lanes, request } = position(world, dc)
    const open = lanes.filter((lane) => !site(world, lane.source).closed)
    const share = open.length ? request / open.length : request
    lanes.forEach((lane) => {
      const hub = site(world, lane.source)
      const want = hub.closed ? 0 : Math.min(share, lane.capacityPerDay * DAY_FRACTION, supplyLimit(hub, lane))
      wanted.push({ lane, share, want })
      perHub.set(hub.id, (perHub.get(hub.id) ?? 0) + want)
    })
  })
  wanted.forEach(({ lane, share, want }) => {
    const hub = site(world, lane.source), asked = perHub.get(hub.id) ?? 0
    const shipped = asked > EMPTY ? want * Math.min(1, hub.capacityPerDay * DAY_FRACTION / asked) : 0
    const fill = share > EMPTY ? shipped / share : 1
    if (!isTemporary(lane) && fill < 0.5 && lane.fill >= 0.5) {
      events.push({ type: 'LaneDelayed', lane: lane.id, hours: Math.round(Math.min(240, lane.transitHours * (fill > 0.05 ? 1 / fill - 1 : 4))) })
    }
    lane.fill = fill
    lane.next = shipped
    world.totals.inbound += shipped
  })
}

// Stores order from their nearest DC, and from their second DC too while the first is in trouble. A DC short of stock
// fills every order by the same share.
const storeOrders = (world: SupplyWorld): void => {
  const asked = new Map<Lane, number>()
  world.byKind.Store.forEach((store) => {
    const { lanes, request } = position(world, store)
    const usable = lanes.length > 1 && site(world, lanes[0].source).health !== 'ok' ? lanes : lanes.slice(0, 1)
    usable.forEach((lane) => asked.set(lane, request / usable.length))
  })
  world.byKind.DC.forEach((dc) => {
    const out = lanesOutOf(world, dc.id)
    const total = out.reduce((sum, lane) => sum + (asked.get(lane) ?? 0), 0)
    const share = total > EMPTY ? Math.min(1, dc.stock / total) : 1
    out.forEach((lane) => {
      lane.next = (asked.get(lane) ?? 0) * share
      dc.stock -= lane.next
    })
    dc.stock = Math.max(0, dc.stock)
  })
}

const commit = (lanes: Lane[]): void => lanes.forEach((lane) => {
  lane.pipeline[lane.head] = lane.next
  lane.inTransit += lane.next
  lane.head = (lane.head + 1) % lane.pipeline.length
  lane.flow = lane.next / DAY_FRACTION
})

const stockHealth = (world: SupplyWorld, events: DomainEvent[]): void => {
  world.byKind.Store.forEach((store) => {
    const empty = store.stock <= EMPTY * store.dailyDemand
    if (empty && !store.outOfStock) { events.push({ type: 'StockedOut', site: store.id }) }
    store.outOfStock = empty
    setHealth(store, coverHealth('Store', store.health, coverDays(world, store), empty), events)
    store.revenueAtRisk = store.health === 'ok' ? 0 : Math.round(store.revenuePerDay * currentDemand(world, store) / store.dailyDemand)
  })
  world.byKind.DC.forEach((dc) => {
    const empty = dc.stock <= EMPTY * dc.dailyDemand
    if (empty && !dc.outOfStock) { events.push({ type: 'StockedOut', site: dc.id }) }
    dc.outOfStock = empty
    setHealth(dc, coverHealth('DC', dc.health, coverDays(world, dc), empty), events)
    const out = lanesOutOf(world, dc.id)
    dc.throughput = out.reduce((sum, lane) => sum + lane.flow, 0)
    dc.revenueAtRisk = out.filter((lane) => lanesInto(world, lane.target)[0]?.id === lane.id)
      .reduce((sum, lane) => sum + site(world, lane.target).revenueAtRisk, 0)
  })
  world.byKind.Hub.forEach((hub) => {
    hub.throughput = lanesOutOf(world, hub.id).filter((lane) => lane.kind === 'serves').reduce((sum, lane) => sum + lane.flow, 0)
  })
}

// Two days after a hub closes, each DC it served that has no other open hub gains a temporary lane from its alternate
// hub, at part of its plan.
const reroute = (world: SupplyWorld, events: DomainEvent[]): void => {
  world.disruptions.filter((d) => d.kind === 'closeHub' && !world.rerouted.has(d.target) && world.simMs - d.from >= REROUTE_AFTER_HOURS * 3_600_000).forEach((d) => {
    world.rerouted.add(d.target)
    lanesOutOf(world, d.target).filter((lane) => lane.kind === 'serves' && !isTemporary(lane)).forEach((lane) => {
      const dc = site(world, lane.target)
      if (lanesInto(world, dc.id).some((other) => !site(world, other.source).closed)) { return }
      const alternate = dc.alternateHub ? site(world, dc.alternateHub) : undefined
      if (!alternate || alternate.closed || world.lanes.has(laneId(alternate.id, dc.id))) { return }
      const reroute = makeLane(alternate.id, dc.id, 'serves', alternate.mode === 'air' ? 'air' : 'road',
        laneTransit('serves', km(alternate.place, dc.place), 'road') * 1.5, dc.dailyDemand * REROUTE_CAPACITY)
      reroute.temporaryFor = d.target
      reroute.plan = reroute.capacityPerDay
      addLane(world, reroute)
      events.push({ type: 'LaneAdded', lane: reroute.id }, { type: 'ExpediteStarted', lane: reroute.id })
    })
  })
}

const step = (world: SupplyWorld): DomainEvent[] => {
  const events: DomainEvent[] = []
  const lanes = tracked(world)
  upstream(world, events)
  hubs(world, events)
  arrivals(lanes, world)
  consumption(world)
  dcOrders(world, events)
  storeOrders(world)
  commit(lanes)
  stockHealth(world, events)
  reroute(world, events)
  return events
}

/**
 * advance
 *
 * @description Moves the world on by `simMs` of simulation time, one fixed step at a time; time short of a whole step
 *              waits for the next call. Returns what happened, in order.
 */

export const advance = (world: SupplyWorld, simMs: number): DomainEvent[] => {
  world.pendingMs += simMs
  const events: DomainEvent[] = []
  while (world.pendingMs >= STEP_MS) {
    world.pendingMs -= STEP_MS
    world.simMs += STEP_MS
    events.push(...step(world))
  }
  return events
}

// Goods held by DCs and stores, and in transit to them: what conservation is checked over.
export const stockInSystem = (world: SupplyWorld): number =>
  [...world.byKind.DC, ...world.byKind.Store].reduce((sum, s) => sum + s.stock, 0)
  + [...world.lanes.values()].reduce((sum, lane) => sum + lane.inTransit, 0)
