import { describe, expect, it } from 'vitest'
import { resolveIdentity } from '../identity'
import { centroid } from '../projection'
import { fromEmsc, fromUsgs, locatorKey, locatorLabel, translateFeatures } from '../records'
import { EMSC_VANUATU, USGS_VANUATU, emscSimeulue, emscVanuatu, usgsSimeulue, usgsVanuatu } from './fixtures'

describe('translating each agency\'s idiom', () => {

  it('reads USGS: epoch milliseconds, depth as the third coordinate, the network that located it', () => {
    expect(fromUsgs(USGS_VANUATU)).toMatchObject({
      agency: 'usgs', id: 'us6000ue7w', time: 1795908696279, lat: -13.8795, lon: 169.4471, depthKm: 10, magnitude: 4.8,
      place: '204 km E of Sola, Vanuatu', tsunami: false, significance: 354, locator: 'us', magnitudeType: 'mb',
    })
    expect(fromUsgs(USGS_VANUATU)?.alert).toBeUndefined()
  })

  it('reads EMSC: ISO times, positive depth from `depth` (its coordinate is negative), the realtime-catalogue id', () => {
    expect(fromEmsc(EMSC_VANUATU)).toMatchObject({
      agency: 'emsc', id: '20261128_0000382', sourceId: '2096890', time: Date.parse('2026-11-28T23:31:36.279Z'), depthKm: 10,
      region: 'VANUATU REGION', locator: 'NEIC', magnitudeType: 'mb',
    })
  })

  it('agrees on the sample: the same instant, place and depth', () => {
    expect([emscVanuatu.time, emscVanuatu.lat, emscVanuatu.lon, emscVanuatu.depthKm]).toEqual([usgsVanuatu.time, usgsVanuatu.lat, usgsVanuatu.lon, usgsVanuatu.depthKm])
  })

  it('drops features it cannot read, and non-earthquakes, and counts them', () => {
    const blast = { ...USGS_VANUATU, id: 'x', properties: { ...USGS_VANUATU.properties, type: 'quarry blast' } }
    expect(translateFeatures({ features: [USGS_VANUATU, blast, { id: 'broken' }] }, fromUsgs)).toMatchObject({ dropped: 2 })
    expect(() => translateFeatures({ nothing: true }, fromUsgs)).toThrow(/no features/)
  })

  it('merges only the one centre known to be the same under two names', () => {
    expect(locatorKey('usgs', 'us')).toBe('NEIC')
    expect(locatorKey('emsc', 'NEIC')).toBe('NEIC')
    expect(locatorKey('usgs', 'ak')).toBe('usgs/ak')
    expect(locatorKey('emsc', 'BMKG')).toBe('emsc/BMKG')
    expect(locatorLabel('usgs/ak')).toBe('ak (USGS network)')
    expect(locatorLabel('emsc/BMKG')).toBe('BMKG')
  })
})

describe('which reports are the same earthquake', () => {

  it('pairs by EventID\'s answer when there is one', () => {
    const identity = resolveIdentity([usgsVanuatu], [emscVanuatu], new Map([['us6000ue7w', { emscSourceId: '2096890', misfit: 0 }]]))
    expect(identity.groups).toEqual([['usgs:us6000ue7w', 'emsc:20261128_0000382']])
    expect(identity.matches.get('emsc:20261128_0000382')).toEqual({ method: 'eventid', misfit: 0 })
  })

  it('runs the published rule for reports EventID was not asked about', () => {
    const identity = resolveIdentity([usgsVanuatu, usgsSimeulue], [emscVanuatu, emscSimeulue], new Map())
    expect(identity.groups).toContainEqual(['usgs:test-us-simeulue', 'emsc:20261129_0000008'])
    expect(identity.matches.get('usgs:us6000ue7w')).toEqual({ method: 'rule', misfit: 0 })
  })

  it('leaves a report alone when EventID found no counterpart', () => {
    const identity = resolveIdentity([usgsVanuatu], [emscVanuatu], new Map([['us6000ue7w', { emscSourceId: null }]]))
    expect(identity.groups).toEqual([])
    expect(identity.matches.size).toBe(0)
  })
})

describe('placing and naming', () => {

  it('places a region at the mean direction of its quakes, across the antimeridian', () => {
    expect(centroid([{ lat: 10, lon: 179 }, { lat: 10, lon: -179 }])).toEqual({ lat: 10.0015, lon: 180 })
    expect(centroid([])).toBeUndefined()
  })

  it('names EMSC\'s own solutions as such', () => {
    expect(locatorLabel(locatorKey('emsc', 'EMSC'))).toBe('EMSC (own solution)')
    expect(locatorLabel(locatorKey('emsc', 'BMKG'))).toBe('BMKG')
  })
})
