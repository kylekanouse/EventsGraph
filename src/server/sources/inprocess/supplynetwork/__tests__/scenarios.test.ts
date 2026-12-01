import { describe, expect, it } from 'vitest'
import { DomainEvent, isTemporary, lanesInto } from '../domain/model'
import { REROUTE_AFTER_HOURS } from '../domain/simulation'
import { SCENARIOS, Storyline, applyStep, dueSteps, resolveHub, resolveSupplier } from '../domain/scenarios'
import { play, world } from './worlds'

const HOUR = 3_600_000

describe('storylines', () => {

  it('lists the steps due in a window, again on every loop', () => {
    const story: Storyline = { label: 'x', loopHours: 100, steps: [{ at: 10, do: 'recoverAll' }, { at: 60, do: 'recoverAll' }] }
    expect(dueSteps(story, 0, 10 * HOUR).map((s) => s.at)).toEqual([10])
    expect(dueSteps(story, 10 * HOUR, 60 * HOUR).map((s) => s.at)).toEqual([60])
    expect(dueSteps(story, 105 * HOUR, 115 * HOUR).map((s) => s.at)).toEqual([10])
    expect(dueSteps(SCENARIOS.steady, 0, 1000 * HOUR)).toEqual([])
    const tour = SCENARIOS.tour
    const once = dueSteps(tour, 0, (tour.loopHours as number) * HOUR).length
    expect(dueSteps(tour, 0, 2 * (tour.loopHours as number) * HOUR)).toHaveLength(2 * once)
  })

  it('closes the busiest named hub: its DCs turn at risk within three simulated days, then reroute and recover', () => {
    const w = world('small', 1)
    const hub = resolveHub(w, 'busiest')
    expect(hub?.guaranteed).toBe(true)
    const alone = [...w.lanes.values()]
      .filter((lane) => lane.source === hub?.id && lane.kind === 'serves' && lanesInto(w, lane.target).length === 1).map((lane) => lane.target)
    expect(alone.length).toBeGreaterThan(0)

    const seen: DomainEvent[] = []
    let firstAtRisk: number | undefined
    play(w, SCENARIOS['port-closure'], 12 + 72, (events, hour) => {
      seen.push(...events)
      if (firstAtRisk === undefined && alone.some((id) => w.sites.get(id)?.health !== 'ok')) { firstAtRisk = hour }
    })
    expect(seen.some((e) => e.type === 'HubClosed' && e.site === hub?.id)).toBe(true)
    expect(firstAtRisk).toBeDefined()
    expect(firstAtRisk as number).toBeLessThanOrEqual(12 + 72)

    const reroutes = [...w.lanes.values()].filter(isTemporary)
    expect(reroutes.length).toBeGreaterThan(0)
    expect(reroutes.every((lane) => lane.temporaryFor === hub?.id && alone.includes(lane.target))).toBe(true)
    const added = seen.filter((e) => e.type === 'LaneAdded')
    expect(added).toHaveLength(reroutes.length)

    expect(applyStep(w, { at: 0, do: 'reopenHub', hub: 'busiest' }).events.filter((e) => e.type === 'LaneRemoved')).toHaveLength(reroutes.length)
    expect([...w.lanes.values()].filter(isTemporary)).toEqual([])
    expect(w.sites.get(hub?.id as string)?.closed).toBe(false)
  })

  it('reroutes only after the delay', () => {
    const w = world('small', 1)
    play(w, { label: 'close', steps: [{ at: 1, do: 'closeHub', hub: 'busiest' }] }, REROUTE_AFTER_HOURS)
    expect([...w.lanes.values()].some(isTemporary)).toBe(false)
    play(w, SCENARIOS.steady, 1)
    expect([...w.lanes.values()].some(isTemporary)).toBe(true)
  })

  it('does nothing for a step that changes nothing, and recovers everything at once', () => {
    const w = world('small', 1)
    expect(applyStep(w, { at: 0, do: 'closeHub', hub: 'rotterdam' }).text).toBe('closed Rotterdam')
    expect(applyStep(w, { at: 0, do: 'closeHub', hub: 'rotterdam' }).text).toBeUndefined()
    expect(applyStep(w, { at: 0, do: 'reopenHub', hub: 'no-such-hub' }).text).toBeUndefined()
    applyStep(w, { at: 0, do: 'demandSpike', region: 'europe', factor: 1.5 })
    applyStep(w, { at: 0, do: 'failSupplier', supplier: 'largestSingleSource', region: 'europe' })
    expect(w.disruptions).toHaveLength(3)
    expect(applyStep(w, { at: 0, do: 'recoverAll' }).text).toBe('recovered everything')
    expect(w.disruptions).toEqual([])
    expect(w.sites.get('Hub:rotterdam')?.closed).toBe(false)
  })

  it('fails a sole-source tier-1 supplier of the region, and the same one again on restore', () => {
    const w = world('small', 1)
    const supplier = resolveSupplier(w, 'largestSingleSource', 'east-asia')
    expect(supplier?.kind).toBe('Supplier')
    expect(supplier?.singleSource).toBe(true)
    expect(supplier?.place.region).toBe('east-asia')
    applyStep(w, { at: 0, do: 'failSupplier', supplier: 'largestSingleSource', region: 'east-asia' })
    expect(supplier?.failed).toBe(true)
    applyStep(w, { at: 0, do: 'restoreSupplier', supplier: 'largestSingleSource', region: 'east-asia' })
    expect(supplier?.failed).toBe(false)
  })

  it('spreads a supplier failure to plants as their components run out', () => {
    const w = world('small', 1)
    const supplier = resolveSupplier(w, 'largestSingleSource', 'east-asia')
    const plants = [...w.lanes.values()].filter((lane) => lane.source === supplier?.id).map((lane) => lane.target)
    play(w, { label: 'fail', steps: [{ at: 1, do: 'failSupplier', supplier: 'largestSingleSource', region: 'east-asia' }] }, 72)
    expect(plants.some((id) => w.sites.get(id)?.health === 'disrupted')).toBe(true)
  })
})
