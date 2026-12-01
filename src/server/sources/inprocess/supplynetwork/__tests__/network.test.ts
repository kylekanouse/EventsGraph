import { describe, expect, it } from 'vitest'
import { createHash } from 'crypto'
import { Scale, SupplyWorld, lanesInto } from '../domain/model'
import { SCALES } from '../domain/network'
import { fork, seeded } from '../domain/random'
import { GUARANTEED_HUBS } from '../domain/places'
import { PLACES, sharedWorld, world } from './worlds'

const fingerprint = (w: SupplyWorld): string => createHash('sha256')
  .update(JSON.stringify([...w.sites.values()]))
  .update(JSON.stringify([...w.lanes.values()].map(({ id, kind, mode, transitHours, capacityPerDay, plan, pipeline }) => [id, kind, mode, transitHours, capacityPerDay, plan, pipeline])))
  .digest('hex')

const count = (w: SupplyWorld, kind: string): number => w.byKind[kind as keyof SupplyWorld['byKind']].length

describe('the seeded generator', () => {

  it('repeats for a seed, differs between seeds, and keeps forked streams independent', () => {
    const draw = (seed: number) => Array.from({ length: 5 }, seeded(seed).next)
    expect(draw(7)).toEqual(draw(7))
    expect(draw(7)).not.toEqual(draw(8))
    expect(fork(1, 'stores').next()).not.toBe(fork(1, 'plants').next())
    const random = seeded(3)
    expect(Array.from({ length: 200 }, () => random.int(1, 3)).every((n) => n >= 1 && n <= 3)).toBe(true)
    expect(seeded(1).weighted([0, 0])).toBe(-1)
    expect(seeded(1).weighted([0, 5, 0])).toBe(1)
  })
})

describe('buildNetwork', () => {

  it('gives the same world for the same scale and seed, and another for another seed', () => {
    expect(fingerprint(world('small', 4))).toBe(fingerprint(world('small', 4)))
    expect(fingerprint(world('small', 4))).not.toBe(fingerprint(world('small', 5)))
  })

  it.each(['small', 'medium'] as Scale[])('builds the %s mix within 5%% of its table', (scale) => {
    const w = sharedWorld(scale)
    const counts = SCALES[scale]
    const expected: Record<string, number> = {
      RawSupplier: counts.raw, ComponentSupplier: counts.t2, Supplier: counts.t1, Plant: counts.plants, Hub: counts.hubs, DC: counts.dcs, Store: counts.stores,
    }
    Object.entries(expected).forEach(([kind, n]) => expect(Math.abs(count(w, kind) - n) / n, kind).toBeLessThanOrEqual(0.05))
  })

  it.each(['small', 'medium', 'large', 'xl'] as Scale[])('has every named hub at %s, and every lane joins two sites once', (scale) => {
    expect(PLACES.guaranteed).toEqual(GUARANTEED_HUBS)
    const w = sharedWorld(scale)
    PLACES.guaranteed.forEach((key) => expect(w.sites.get(`Hub:${key}`)?.guaranteed, key).toBe(true))
    const pairs = new Set<string>()
    w.lanes.forEach((lane) => {
      expect(w.sites.has(lane.source) && w.sites.has(lane.target), lane.id).toBe(true)
      expect(lane.source).not.toBe(lane.target)
      const pair = [lane.source, lane.target].sort().join('|')
      expect(pairs.has(pair), lane.id).toBe(false)
      pairs.add(pair)
    })
  })

  it('serves every store from one or two DCs and every DC from one or two hubs with an alternate', () => {
    const w = sharedWorld('medium')
    w.byKind.Store.forEach((store) => expect(lanesInto(w, store.id).length).toBeGreaterThanOrEqual(1))
    w.byKind.Store.forEach((store) => expect(lanesInto(w, store.id).length).toBeLessThanOrEqual(2))
    w.byKind.DC.forEach((dc) => {
      expect([1, 2]).toContain(lanesInto(w, dc.id).length)
      expect(dc.alternateHub && w.sites.get(dc.alternateHub)?.kind).toBe('Hub')
    })
  })

  it('names no real company: suppliers get invented names, sites the city they are in', () => {
    const w = sharedWorld('small')
    w.byKind.Supplier.forEach((s) => expect(s.name).toMatch(/^[A-Z][a-z]+ (Assemblies|Modules|Systems|Subassemblies)$/))
    w.byKind.Store.slice(0, 50).forEach((s) => expect(s.name).toBe(`${s.place.name} Store ${s.id.match(/-(\d{2})(?:-\d+)?$/)?.[1]}`))
    w.byKind.DC.forEach((dc) => expect(dc.name).toBe(`${dc.place.name} DC`))
  })

  it('marks a sole-source tier-1 supplier in every region that makes things', () => {
    const w = sharedWorld('small')
    const regions = new Set(w.byKind.Supplier.filter((s) => s.singleSource).map((s) => s.place.region))
    ;['east-asia', 'europe', 'south-asia', 'north-america', 'latin-america', 'mena'].forEach((region) => expect(regions.has(region as never), region).toBe(true))
  })
})
