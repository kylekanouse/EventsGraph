import { describe, expect, it } from 'vitest'
import { ActionResultSchema } from '../../../../../contract'
import { Site, SiteKind, SupplyWorld, addLane, makeLane } from '../domain/model'
import { impactOf } from '../domain/impact'
import { describe as describeSite, impact } from '../adapter/details'
import { SCENARIO_NODE } from '../adapter/project'

const site = (id: string, kind: SiteKind, extra: Partial<Site> = {}): Site => ({
  id, kind, name: id, place: { name: 'Town', country: 'Nowhere', region: 'europe', lat: 0, lon: 0, population: 1 }, guaranteed: false, singleSource: false,
  dailyDemand: 10, capacityPerDay: 20, revenuePerDay: 1000, targetDays: 2.5, leadDays: 0, stock: 25, buffer: 0, input: 1, output: 1, throughput: 10,
  revenueAtRisk: 0, health: 'ok', failed: false, closed: false, outOfStock: false, ...extra,
})

// supplier → plant → hub → DC → stores; and a second hub with its own DC, joined to the first by a lane.
const smallWorld = (stores: number): SupplyWorld => {
  const sites = [
    site('Supplier:s', 'Supplier'), site('Plant:p', 'Plant'), site('Hub:a', 'Hub', { health: 'closed', closed: true }), site('Hub:b', 'Hub'),
    site('DC:a', 'DC', { stock: 5, health: 'at-risk' }), site('DC:b', 'DC'),
    ...Array.from({ length: stores }, (_v, i) => site(`Store:${String(i).padStart(2, '0')}`, 'Store', {
      stock: i + 1, health: i < 3 ? 'disrupted' : 'at-risk', revenueAtRisk: 1000,
    })),
  ]
  const w: SupplyWorld = {
    scale: 'small', seed: 1, sites: new Map(sites.map((s) => [s.id, s])), byKind: { RawSupplier: [], ComponentSupplier: [], Supplier: [], Plant: [], Hub: [], DC: [], Store: [] },
    lanes: new Map(), outOf: new Map(), into: new Map(), simMs: 0, pendingMs: 0, disruptions: [], rerouted: new Set(), phase: 'Steady state', totals: { inbound: 0, consumed: 0 },
  }
  sites.forEach((s) => w.byKind[s.kind].push(s))
  addLane(w, makeLane('Supplier:s', 'Plant:p', 'supplies', 'road', 12, 100))
  addLane(w, makeLane('Plant:p', 'Hub:a', 'ships-via', 'road', 12, 100))
  addLane(w, makeLane('Hub:a', 'Hub:b', 'lane', 'sea', 100, 100))
  addLane(w, makeLane('Hub:a', 'DC:a', 'serves', 'road', 12, 100))
  addLane(w, makeLane('Hub:b', 'DC:b', 'serves', 'road', 12, 100))
  sites.filter((s) => s.kind === 'Store').forEach((s) => addLane(w, makeLane('DC:a', s.id, 'replenishes', 'road', 4, 30)))
  return w
}

describe('impactOf', () => {

  it('walks downstream but not across hub-to-hub lanes, and finds the first stock-out and the revenue at risk', () => {
    const w = smallWorld(5)
    const answer = impactOf(w, 'Hub:a')
    expect(answer?.reachable).toBe(6)
    expect(answer?.byHealth).toEqual({ 'ok': 0, 'at-risk': 3, 'disrupted': 3, 'closed': 0 })
    expect(answer?.affected[0].site.id).toBe('Store:00')
    expect(answer?.earliestStockOutHours).toBeCloseTo(0.1 * 24)
    expect(answer?.revenueAtRiskPerDay).toBe(5000)
    expect(impactOf(w, 'Supplier:s')?.reachable).toBe(8)
    expect(impactOf(w, 'Store:00')?.reachable).toBe(0)
    expect(impactOf(w, 'Nowhere:x')).toBeUndefined()
  })
})

describe('the impact and describe answers', () => {

  it('are valid details, cap the table at 20 rows, and open with the synthetic-data note', () => {
    const w = smallWorld(30)
    const answer = ActionResultSchema.parse(impact(w, 'Hub:a'))
    expect(answer.type).toBe('details')
    if (answer.type !== 'details') { return }
    expect(answer.details.sections[0].title).toBe('Synthetic data')
    const table = answer.details.sections.find((section) => 'table' in section)
    expect(table && 'table' in table ? table.table.rows.length : 0).toBe(20)
    expect(table?.title).toBe('First 20 of 31 sites in trouble')
    ;['Hub:a', 'DC:a', 'Store:01', 'Supplier:s', 'Plant:p', SCENARIO_NODE].forEach((id) => {
      const described = ActionResultSchema.parse(describeSite(w, id, 'Steady state'))
      expect(described.type === 'details' && described.details.sections[0].title, id).toBe('Synthetic data')
    })
    expect(() => describeSite(w, 'Nowhere:x', 'Steady state')).toThrow('not a site')
    expect(() => impact(w, undefined)).toThrow('Impact is answered for sites')
  })
})
