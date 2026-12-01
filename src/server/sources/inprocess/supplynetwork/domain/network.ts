import { HubPlace, Places, km, slug } from './places'
import { Random, fork } from './random'
import {
  Lane, LaneKind, Mode, Place, REGION_KEYS, RegionKey, Scale, Site, SiteKind, SupplyWorld, TIERS, TIER_OF, addLane, makeLane,
} from './model'

export interface ScaleCounts {
  raw: number
  t2: number
  t1: number
  plants: number
  hubs: number
  dcs: number
  stores: number
}

export const SCALES: Record<Scale, ScaleCounts> = {
  small: { raw: 150, t2: 300, t1: 120, plants: 12, hubs: 40, dcs: 30, stores: 1200 },
  medium: { raw: 400, t2: 800, t1: 320, plants: 24, hubs: 60, dcs: 70, stores: 3300 },
  large: { raw: 800, t2: 1600, t1: 650, plants: 40, hubs: 90, dcs: 130, stores: 6700 },
  xl: { raw: 1500, t2: 3000, t1: 1200, plants: 60, hubs: 120, dcs: 240, stores: 12000 },
}

const STORE_SHARE: Record<RegionKey, number> = {
  'europe': 0.27, 'north-america': 0.22, 'east-asia': 0.25, 'latin-america': 0.1, 'south-asia': 0.06, 'mena': 0.05, 'africa': 0.05,
}

const MAKE_SHARE: Record<RegionKey, number> = {
  'east-asia': 0.42, 'europe': 0.2, 'south-asia': 0.12, 'north-america': 0.12, 'latin-america': 0.1, 'mena': 0.04, 'africa': 0,
}

// Regions with plants and suppliers, where a supplier can fail.
export const MAKING_REGIONS: RegionKey[] = REGION_KEYS.filter((region) => MAKE_SHARE[region] > 0)

export const STORE_TARGET_DAYS: number = 2.5

export const DC_TARGET_DAYS: number = 2.5

export const PLANT_BUFFER_MAX: number = 3

const REVENUE_PER_UNIT: number = 850

const AIR_SHARE: number = 0.25

const SYLLABLES = ['al', 'bar', 'cor', 'dan', 'el', 'fen', 'gar', 'hal', 'is', 'jor', 'kel', 'lun', 'mar', 'nor', 'or', 'pel', 'quin', 'ros', 'sel', 'tor', 'ul', 'var', 'wen', 'yel', 'zan']

const TRADES: Record<'RawSupplier' | 'ComponentSupplier' | 'Supplier', string[]> = {
  RawSupplier: ['Resins', 'Steel', 'Pulp', 'Cotton', 'Glass', 'Aluminium', 'Polymers', 'Minerals'],
  ComponentSupplier: ['Components', 'Electronics', 'Packaging', 'Fasteners', 'Textiles', 'Moulding'],
  Supplier: ['Assemblies', 'Modules', 'Systems', 'Subassemblies'],
}

const ID_PREFIX: Record<'RawSupplier' | 'ComponentSupplier' | 'Supplier', string> = { RawSupplier: 'r', ComponentSupplier: 'c', Supplier: 's' }

// Largest remainder: whole counts per region that add up to the total.
const apportion = (total: number, shares: Record<RegionKey, number>): Record<RegionKey, number> => {
  const sum = REGION_KEYS.reduce((all, region) => all + shares[region], 0)
  const exact = REGION_KEYS.map((region) => ({ region, value: total * shares[region] / sum }))
  const out = Object.fromEntries(exact.map(({ region, value }) => [region, Math.floor(value)])) as Record<RegionKey, number>
  let left = total - REGION_KEYS.reduce((all, region) => all + out[region], 0)
  ;[...exact].sort((a, b) => (b.value - Math.floor(b.value)) - (a.value - Math.floor(a.value))).forEach(({ region }) => {
    if (left > 0) { out[region]++; left-- }
  })
  return out
}

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value))

const mean = (values: number[]): number => values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0

// Large ports draw trade from further away, so the named hubs serve a wide area.
const pull = (hub: HubPlace): number => (hub.guaranteed ? 2.5 : 1) * (hub.rank <= 3 ? 1.6 : hub.rank === 4 ? 1.35 : hub.rank === 5 ? 1.15 : 1)

class Builder {

  private _ids: Set<string> = new Set()

  readonly sites: Site[] = []

  readonly lanes: Lane[] = []

  private _laneIds: Set<string> = new Set()

  hubPlace: Map<string, HubPlace> = new Map()

  uniqueId(kind: SiteKind, base: string): string {
    let id = `${kind}:${base}`, n = 2
    while (this._ids.has(id)) { id = `${kind}:${base}-${n++}` }
    this._ids.add(id)
    return id
  }

  site(kind: SiteKind, id: string, name: string, place: Place, extra: Partial<Site> = {}): Site {
    const site: Site = {
      id, kind, name, place, guaranteed: false, singleSource: false, dailyDemand: 0, capacityPerDay: 0, revenuePerDay: 0, targetDays: 0, leadDays: 0,
      stock: 0, buffer: 0, input: 1, output: 1, throughput: 0, revenueAtRisk: 0, health: 'ok', failed: false, closed: false, outOfStock: false,
      ...extra,
    }
    this.sites.push(site)
    return site
  }

  hasLane(source: string, target: string): boolean { return this._laneIds.has(`${source}>${target}`) || this._laneIds.has(`${target}>${source}`) }

  lane(source: Site, target: Site, kind: LaneKind, mode: Mode, transitHours: number): void {
    this._laneIds.add(`${source.id}>${target.id}`)
    this.lanes.push(makeLane(source.id, target.id, kind, mode, transitHours, 0))
  }
}

const byPopulation = (places: Place[]): Place[] => [...places].sort((a, b) => b.population - a.population)

const drawCities = (random: Random, places: Place[], n: number, distinct: boolean): Place[] => {
  const weights = places.map((p) => p.population)
  const out: Place[] = []
  for (let i = 0; i < n && places.length; i++) {
    const index = random.weighted(weights)
    if (index < 0) { break }
    out.push(places[index])
    if (distinct) { weights[index] = 0 }
  }
  return out
}

const nearestBy = <T>(items: T[], score: (item: T) => number, n: number): T[] =>
  items.map((item) => ({ item, s: score(item) })).sort((a, b) => a.s - b.s).slice(0, n).map(({ item }) => item)

const chooseHubs = (places: Places, count: number): HubPlace[] => {
  const chosen: HubPlace[] = places.hubs.filter((hub) => hub.guaranteed)
  const taken = new Set(chosen.map((hub) => hub.key))
  const perRegion = apportion(Math.max(0, count - chosen.length), Object.fromEntries(REGION_KEYS.map((r) => [r, (STORE_SHARE[r] + MAKE_SHARE[r]) / 2])) as Record<RegionKey, number>)
  REGION_KEYS.forEach((region) => {
    const n = perRegion[region], air = Math.round(n * AIR_SHARE)
    const take = (mode: 'sea' | 'air', wanted: number): number => {
      const found = places.hubs.filter((hub) => hub.region === region && hub.mode === mode && !taken.has(hub.key)).slice(0, wanted)
      found.forEach((hub) => { chosen.push(hub); taken.add(hub.key) })
      return found.length
    }
    const gotAir = take('air', air)
    take('sea', n - gotAir)
  })
  return chosen
}

const supplierName = (random: Random, kind: 'RawSupplier' | 'ComponentSupplier' | 'Supplier'): string => {
  const word = random.pick(SYLLABLES) + random.pick(SYLLABLES) + (random.chance(0.4) ? random.pick(SYLLABLES) : '')
  return `${word[0].toUpperCase()}${word.slice(1)} ${random.pick(TRADES[kind])}`
}

const transit = (kind: LaneKind, distance: number, mode: Mode): number => {
  switch (kind) {
    case 'supplies': return clamp(12 + distance / 40, 12, 240)
    case 'ships-via': return clamp(6 + distance / 50, 6, 96)
    case 'lane': return mode === 'air' ? 4 + distance / 800 : Math.max(24, distance / 30)
    case 'serves': return clamp(4 + distance / 60, 4, 48)
    case 'replenishes': return clamp(2 + distance / 60, 2, 24)
  }
}

export const laneTransit = transit

/**
 * buildNetwork
 *
 * @description The world for a scale and a seed: hubs from the places data with the named ones always present, plants
 *              and suppliers in tiers where things are made, DCs in the largest cities of each region and stores
 *              spread by population. The same scale, seed and places give the same world.
 */

export const buildNetwork = (scale: Scale, seed: number, places: Places): SupplyWorld => {
  const counts = SCALES[scale]
  const b = new Builder()
  const inRegion = (region: RegionKey): Place[] => places.places.filter((p) => p.region === region)

  const hubs = chooseHubs(places, counts.hubs).map((hub) => {
    const site = b.site('Hub', b.uniqueId('Hub', hub.key), hub.name, hub, { mode: hub.mode, guaranteed: hub.guaranteed })
    b.hubPlace.set(site.id, hub)
    return site
  })
  const pulled = (from: Place) => (hub: Site): number => km(from, hub.place) / pull(b.hubPlace.get(hub.id) as HubPlace)

  const lanesRandom = fork(seed, 'lanes')
  const sea = hubs.filter((hub) => hub.mode === 'sea')
  sea.forEach((hub) => {
    const same = nearestBy(sea.filter((other) => other !== hub && other.place.region === hub.place.region), (other) => km(hub.place, other.place), 1)
    const far = nearestBy(sea.filter((other) => other.place.region !== hub.place.region), (other) => km(hub.place, other.place), lanesRandom.int(2, 3))
    ;[...same, ...far].forEach((other) => {
      if (!b.hasLane(hub.id, other.id)) { b.lane(hub, other, 'lane', 'sea', transit('lane', km(hub.place, other.place), 'sea')) }
    })
  })
  const largestAir = REGION_KEYS.map((region) => hubs.find((hub) => hub.mode === 'air' && hub.place.region === region)).filter((hub): hub is Site => !!hub)
  largestAir.forEach((a, i) => largestAir.slice(i + 1).forEach((other) => {
    if (!b.hasLane(a.id, other.id)) { b.lane(a, other, 'lane', 'air', transit('lane', km(a.place, other.place), 'air')) }
  }))

  const plantRandom = fork(seed, 'plants')
  const plantCount = apportion(counts.plants, MAKE_SHARE)
  const plants = REGION_KEYS.flatMap((region) => drawCities(plantRandom, inRegion(region), plantCount[region], true).map((city) =>
    b.site('Plant', b.uniqueId('Plant', slug(city.name)), `${city.name} Plant`, city, { buffer: plantRandom.between(1, 2) })))
  plants.forEach((plant) => nearestBy(hubs, pulled(plant.place), 2).forEach((hub) => b.lane(plant, hub, 'ships-via', 'road', transit('ships-via', km(plant.place, hub.place), 'road'))))

  const supplierTier = (kind: 'RawSupplier' | 'ComponentSupplier' | 'Supplier', n: number): Site[] => {
    const random = fork(seed, `suppliers:${kind}`)
    const perRegion = apportion(n, MAKE_SHARE)
    let index = 0
    return REGION_KEYS.flatMap((region) => drawCities(random, inRegion(region), perRegion[region], false).map((city) =>
      b.site(kind, b.uniqueId(kind, `${ID_PREFIX[kind]}-${String(++index).padStart(4, '0')}`), supplierName(random, kind), city)))
  }
  const raw = supplierTier('RawSupplier', counts.raw)
  const t2 = supplierTier('ComponentSupplier', counts.t2)
  const t1 = supplierTier('Supplier', counts.t1)

  // Each supplier gets one customer, mostly near it; extra customers go to suppliers that already have many, so a few
  // grow large; then every customer still without a supplier gets one.
  const linkTier = (label: string, suppliers: Site[], customers: Site[]): void => {
    if (!suppliers.length || !customers.length) { return }
    const random = fork(seed, `links:${label}`)
    const local = (region: RegionKey): Site[] => {
      const found = customers.filter((c) => c.place.region === region)
      return found.length ? found : customers
    }
    const degree = new Map<Site, number>(suppliers.map((s) => [s, 0]))
    const supplied = new Set<Site>()
    const link = (supplier: Site, customer: Site): boolean => {
      if (b.hasLane(supplier.id, customer.id)) { return false }
      const distance = km(supplier.place, customer.place)
      b.lane(supplier, customer, 'supplies', distance > 2500 ? 'sea' : 'road', transit('supplies', distance, 'road'))
      degree.set(supplier, (degree.get(supplier) ?? 0) + 1)
      supplied.add(customer)
      return true
    }
    suppliers.forEach((supplier) => link(supplier, random.pick(local(supplier.place.region))))
    const extra = Math.round(suppliers.length * 0.5)
    for (let i = 0; i < extra; i++) {
      const supplier = suppliers[random.weighted(suppliers.map((s) => (degree.get(s) ?? 0) + 1))]
      link(supplier, random.chance(0.8) ? random.pick(local(supplier.place.region)) : random.pick(customers))
    }
    customers.filter((c) => !supplied.has(c)).forEach((customer) => {
      const near = suppliers.filter((s) => s.place.region === customer.place.region)
      link(random.pick(near.length ? near : suppliers), customer)
    })
  }
  linkTier('raw', raw, t2)
  linkTier('t2', t2, t1)
  linkTier('t1', t1, plants)

  const singleRandom = fork(seed, 'single')
  const suppliers = [...raw, ...t2, ...t1]
  const outDegree = new Map<string, number>()
  b.lanes.forEach((lane) => { if (lane.kind === 'supplies') { outDegree.set(lane.source, (outDegree.get(lane.source) ?? 0) + 1) } })
  suppliers.forEach((s) => { if (singleRandom.chance(0.05)) { s.singleSource = true } })
  // Every region that makes things has a sole-source tier-1 supplier, so a storyline can fail one at any scale.
  MAKING_REGIONS.forEach((region) => {
    const largest = t1.filter((s) => s.place.region === region).sort((x, y) => (outDegree.get(y.id) ?? 0) - (outDegree.get(x.id) ?? 0))[0]
    if (largest) { largest.singleSource = true }
  })

  const dcRandom = fork(seed, 'dcs')
  const dcCount = apportion(counts.dcs, STORE_SHARE)
  const dcs = REGION_KEYS.flatMap((region) => byPopulation(inRegion(region)).slice(0, dcCount[region]).map((city) =>
    b.site('DC', b.uniqueId('DC', slug(city.name)), `${city.name} DC`, city, { targetDays: DC_TARGET_DAYS })))
  const dcHubs = new Map<Site, Site[]>()
  dcs.forEach((dc) => {
    const ranked = nearestBy(hubs, pulled(dc.place), 3)
    const served = ranked.slice(0, dcRandom.chance(0.25) ? 2 : 1)
    dcHubs.set(dc, served)
    dc.alternateHub = ranked.find((hub) => !served.includes(hub))?.id
    served.forEach((hub) => b.lane(hub, dc, 'serves', hub.mode === 'air' ? 'air' : 'road', transit('serves', km(hub.place, dc.place), 'road')))
  })

  const storeRandom = fork(seed, 'stores')
  const storeCount = apportion(counts.stores, STORE_SHARE)
  const perCity = new Map<string, number>()
  const stores = REGION_KEYS.flatMap((region) => {
    const regionDcs = dcs.filter((dc) => dc.place.region === region)
    return drawCities(storeRandom, inRegion(region), storeCount[region], false).map((city) => {
      const n = (perCity.get(`${city.name}|${city.country}`) ?? 0) + 1
      perCity.set(`${city.name}|${city.country}`, n)
      const place: Place = { ...city, lat: Math.round((city.lat + storeRandom.between(-0.05, 0.05)) * 1000) / 1000, lon: Math.round((city.lon + storeRandom.between(-0.05, 0.05)) * 1000) / 1000 }
      const demand = Math.max(3, Math.round(storeRandom.between(6, 14) * (1 + 0.25 * Math.log10(Math.max(city.population, 20000) / 100000)) * 10) / 10)
      const store = b.site('Store', b.uniqueId('Store', `${slug(city.name)}-${String(n).padStart(2, '0')}`), `${city.name} Store ${String(n).padStart(2, '0')}`, place, {
        dailyDemand: demand, revenuePerDay: Math.round(demand * REVENUE_PER_UNIT), targetDays: STORE_TARGET_DAYS,
      })
      const pool = regionDcs.length ? regionDcs : dcs
      nearestBy(pool, (dc) => km(place, dc.place), storeRandom.chance(0.3) ? 2 : 1)
        .forEach((dc) => b.lane(dc, store, 'replenishes', 'road', transit('replenishes', km(dc.place, place), 'road')))
      return store
    })
  })

  const into = new Map<string, Lane[]>(), outOf = new Map<string, Lane[]>()
  b.lanes.forEach((lane) => {
    into.set(lane.target, [...(into.get(lane.target) ?? []), lane])
    outOf.set(lane.source, [...(outOf.get(lane.source) ?? []), lane])
  })
  const sitesById = new Map(b.sites.map((site) => [site.id, site]))

  stores.forEach((store) => {
    const [primary, ...others] = into.get(store.id) ?? []
    const dc = sitesById.get(primary.source) as Site
    dc.dailyDemand += store.dailyDemand
    dc.revenuePerDay += store.revenuePerDay
    primary.capacityPerDay = store.dailyDemand * 3
    others.forEach((lane) => { lane.capacityPerDay = store.dailyDemand * 3 })
    primary.flow = store.dailyDemand
  })
  dcs.forEach((dc) => {
    const served = into.get(dc.id) ?? []
    served.forEach((lane) => {
      lane.capacityPerDay = dc.dailyDemand * (served.length === 1 ? 2.5 : 0.75)
      lane.flow = dc.dailyDemand / served.length
      const hub = sitesById.get(lane.source) as Site
      hub.dailyDemand += lane.flow
    })
  })
  hubs.forEach((hub) => { hub.capacityPerDay = hub.dailyDemand * 1.8 })
  const totalDemand = stores.reduce((sum, store) => sum + store.dailyDemand, 0)
  const weights = plants.map(() => plantRandom.between(0.6, 1.4)), weightSum = weights.reduce((a, c) => a + c, 0)
  plants.forEach((plant, i) => {
    plant.dailyDemand = totalDemand * weights[i] / weightSum
    plant.capacityPerDay = plant.dailyDemand * 1.2
    ;(outOf.get(plant.id) ?? []).forEach((lane) => { lane.flow = plant.dailyDemand / 2 })
  })
  ;[t1, t2, raw].forEach((tier) => tier.forEach((supplier) => {
    ;(outOf.get(supplier.id) ?? []).forEach((lane) => {
      const customer = sitesById.get(lane.target) as Site
      lane.flow = customer.dailyDemand / (into.get(customer.id) ?? []).length
      supplier.dailyDemand += lane.flow
    })
    supplier.capacityPerDay = supplier.dailyDemand * 1.2
  }))
  b.lanes.forEach((lane) => {
    if (lane.kind === 'supplies' || lane.kind === 'ships-via' || lane.kind === 'lane') { lane.capacityPerDay = Number.POSITIVE_INFINITY }
  })

  const startRandom = fork(seed, 'start')
  ;[...dcs, ...stores].forEach((site) => {
    const inbound = into.get(site.id) ?? []
    site.leadDays = mean(inbound.map((lane) => lane.transitHours)) / 24
    site.stock = site.dailyDemand * site.targetDays * startRandom.between(0.95, 1.15)
  })
  b.sites.forEach((site) => { site.throughput = site.dailyDemand })

  const world: SupplyWorld = {
    scale, seed, sites: new Map(), byKind: { RawSupplier: [], ComponentSupplier: [], Supplier: [], Plant: [], Hub: [], DC: [], Store: [] },
    lanes: new Map(), outOf: new Map(), into: new Map(), simMs: 0, pendingMs: 0, disruptions: [], rerouted: new Set(), phase: 'Steady state',
    totals: { inbound: 0, consumed: 0 },
  }
  TIERS.forEach((tier) => b.sites.filter((site) => TIER_OF[site.kind] === tier).forEach((site) => {
    world.sites.set(site.id, site)
    world.byKind[site.kind].push(site)
  }))
  // Lanes start carrying their planned flow, so the world opens in a steady state rather than filling up.
  b.lanes.forEach((lane) => addLane(world, makeLane(lane.source, lane.target, lane.kind, lane.mode, lane.transitHours, lane.capacityPerDay, lane.flow)))
  return world
}
