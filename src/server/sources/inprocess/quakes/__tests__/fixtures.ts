import { EventIdAnswer, NearbyQuery, QuakeApis } from '../apis'
import { QuakeRecord, fromEmsc, fromUsgs } from '../records'

// Features as the agencies published them on 2026-11-28 and 29, trimmed to the fields the translators read.
export const USGS_VANUATU = {
  type: 'Feature',
  id: 'us6000ue7w',
  geometry: { type: 'Point', coordinates: [169.4471, -13.8795, 10] },
  properties: {
    mag: 4.8, place: '204 km E of Sola, Vanuatu', time: 1795908696279, updated: 1795911885040,
    url: 'https://earthquake.usgs.gov/earthquakes/eventpage/us6000ue7w', alert: null, status: 'reviewed', tsunami: 0, sig: 354,
    net: 'us', magType: 'mb', type: 'earthquake',
  },
}

export const EMSC_VANUATU = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [169.4471, -13.8795, -10.0] },
  id: '20261128_0000382',
  properties: {
    source_id: '2096890', source_catalog: 'EMSC-RTS', lastupdate: '2026-11-29T00:24:52.760698Z', time: '2026-11-28T23:31:36.279Z',
    flynn_region: 'VANUATU REGION', lat: -13.8795, lon: 169.4471, depth: 10.0, evtype: 'ke', auth: 'NEIC', mag: 4.8, magtype: 'mb',
    unid: '20261128_0000382',
  },
}

export const EMSC_SIMEULUE = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [95.5, 2.59, -10.0] },
  id: '20261129_0000008',
  properties: {
    source_id: '2096896', source_catalog: 'EMSC-RTS', lastupdate: '2026-11-29T00:49:19.014877Z', time: '2026-11-29T00:41:04.0Z',
    flynn_region: 'SIMEULUE, INDONESIA', lat: 2.59, lon: 95.5, depth: 10.0, evtype: 'ke', auth: 'BMKG', mag: 3.6, magtype: 'm',
    unid: '20261129_0000008',
  },
}

export const usgsVanuatu = fromUsgs(USGS_VANUATU) as QuakeRecord
export const emscVanuatu = fromEmsc(EMSC_VANUATU) as QuakeRecord
export const emscSimeulue = fromEmsc(EMSC_SIMEULUE) as QuakeRecord

// Not real events: made-up reports for cases the samples do not cover.
export const usgsAlaska: QuakeRecord = {
  agency: 'usgs', id: 'test-ak-1', time: Date.parse('2026-11-29T00:10:00Z'), lat: 61.2, lon: -150.1, depthKm: 35, magnitude: 3.1,
  magnitudeType: 'ml', place: 'test place, Alaska', alert: undefined, tsunami: false, locator: 'ak',
}

export const usgsSimeulue: QuakeRecord = {
  agency: 'usgs', id: 'test-us-simeulue', time: Date.parse('2026-11-29T00:41:06.5Z'), lat: 2.62, lon: 95.47, depthKm: 12, magnitude: 3.9,
  magnitudeType: 'mb', place: 'test place, Indonesia', alert: 'yellow', tsunami: true, locator: 'us',
}

export class FakeApis implements QuakeApis {

  usgs: QuakeRecord[] = []

  emsc: QuakeRecord[] = []

  usgsAround: QuakeRecord[] = []

  emscAround: QuakeRecord[] = []

  answers: Map<string, EventIdAnswer> = new Map()

  failUsgs: string | undefined

  calls: string[] = []

  async usgsRecent(): Promise<QuakeRecord[]> {
    this.calls.push('usgsRecent')
    if (this.failUsgs) { throw new Error(this.failUsgs) }
    return this.usgs
  }

  async emscRecent(): Promise<QuakeRecord[]> { this.calls.push('emscRecent'); return this.emsc }

  async usgsNearby(query: NearbyQuery): Promise<QuakeRecord[]> { this.calls.push(`usgsNearby ${query.radiusKm}`); return this.usgsAround }

  async emscNearby(query: NearbyQuery): Promise<QuakeRecord[]> { this.calls.push(`emscNearby ${query.radiusKm}`); return this.emscAround }

  async eventIdForUsgs(usgsId: string): Promise<EventIdAnswer> {
    this.calls.push(`eventId ${usgsId}`)
    return this.answers.get(usgsId) ?? { emscSourceId: null }
  }
}
