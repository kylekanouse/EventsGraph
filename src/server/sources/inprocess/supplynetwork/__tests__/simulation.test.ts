import { describe, expect, it } from 'vitest'
import { COVER_RULES, coverHealth, stockInSystem } from '../domain/simulation'
import { SCENARIOS } from '../domain/scenarios'
import { play, world } from './worlds'

describe('the simulation', () => {

  it('keeps a steady world healthy for ten simulated days', () => {
    const w = world('small', 2)
    play(w, SCENARIOS.steady, 240)
    expect([...w.sites.values()].filter((site) => site.health !== 'ok').map((site) => `${site.id} ${site.health}`)).toEqual([])
  })

  it('never lets stock go negative, and conserves it: what arrives is held, in transit, or sold', () => {
    const w = world('small', 3)
    const start = stockInSystem(w)
    let lowest = Infinity
    play(w, SCENARIOS.tour, 400, () => w.sites.forEach((site) => { lowest = Math.min(lowest, site.stock) }))
    expect(lowest).toBeGreaterThanOrEqual(0)
    const expected = start + w.totals.inbound - w.totals.consumed
    expect(Math.abs(stockInSystem(w) - expected) / expected).toBeLessThan(1e-9)
  })

  it('reads health from cover, recovering only past the higher threshold', () => {
    const { atRisk, okAgain, disrupted, riskAgain } = COVER_RULES.Store
    expect(coverHealth('Store', 'ok', atRisk + 0.1, false)).toBe('ok')
    expect(coverHealth('Store', 'ok', atRisk - 0.1, false)).toBe('at-risk')
    expect(coverHealth('Store', 'at-risk', (atRisk + okAgain) / 2, false)).toBe('at-risk')
    expect(coverHealth('Store', 'at-risk', okAgain, false)).toBe('ok')
    expect(coverHealth('Store', 'ok', disrupted - 0.1, false)).toBe('disrupted')
    expect(coverHealth('Store', 'disrupted', (disrupted + riskAgain) / 2, false)).toBe('disrupted')
    expect(coverHealth('Store', 'disrupted', riskAgain, false)).toBe('at-risk')
    expect(coverHealth('Store', 'ok', 5, true)).toBe('disrupted')
  })
})
