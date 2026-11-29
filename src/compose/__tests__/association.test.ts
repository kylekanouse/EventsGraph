import { describe, expect, it } from 'vitest'
import { EVENTID_DEFAULTS, associate, distanceKm, misfit } from '../association'

// The same Vanuatu quake as USGS (us6000ue7w) and EMSC (20261128_0000382) published it on 2026-11-28.
const usgs = { lat: -13.8795, lon: 169.4471, time: 1795908696279, magnitude: 4.8 }
const emsc = { lat: -13.8795, lon: 169.4471, time: Date.parse('2026-11-28T23:31:36.279Z'), magnitude: 4.8 }

describe('the EventID association rule', () => {

  it('scores identical reports zero', () => {
    expect(misfit(usgs, emsc)).toBe(0)
  })

  it('adds each difference over its tolerance', () => {
    const later = { ...emsc, time: emsc.time + 6500, magnitude: 5.2 }
    expect(misfit(usgs, later)).toBeCloseTo(6.5 / EVENTID_DEFAULTS.misfitSec + 0.4 / EVENTID_DEFAULTS.misfitMag, 6)
  })

  it('collects only within the time and angular windows', () => {
    expect(misfit(usgs, { ...emsc, time: emsc.time + 61000 })).toBeUndefined()
    expect(misfit(usgs, { ...emsc, lat: emsc.lat + 1.6 })).toBeUndefined()
  })

  it('needs two of the three differences under 1.2 times their tolerance', () => {
    // 50 s apart and a full magnitude unit apart: only location is close.
    expect(misfit(usgs, { ...emsc, time: emsc.time + 50000, magnitude: 5.8 })).toBeUndefined()
    // Without magnitudes, location and time must both be close.
    expect(misfit({ ...usgs, magnitude: undefined }, { ...emsc, time: emsc.time + 5000 })).toBeCloseTo(5 / 13, 6)
    expect(misfit({ ...usgs, magnitude: undefined }, { ...emsc, time: emsc.time + 20000 })).toBeUndefined()
  })

  it('measures great-circle distance', () => {
    expect(distanceKm({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(111.19, 1)
  })

  it('pairs one to one, lowest misfit first', () => {
    const near = { ...emsc, time: emsc.time + 2000 }, nearer = { ...emsc, time: emsc.time + 500 }
    expect(associate([usgs], [near, nearer])).toEqual([[0, 1, expect.closeTo(0.5 / 13, 6)]])
    expect(associate([usgs, { ...usgs, time: usgs.time + 2000 }], [nearer]).map(([i, j]) => [i, j])).toEqual([[0, 0]])
  })
})
