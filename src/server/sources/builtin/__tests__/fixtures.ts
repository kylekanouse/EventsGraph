// The answers both earthquake pipelines are checked on, and the world the retired in-code oracle built from them.
import frozen from './quakes.frozen.json'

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

const usgsFeature = (id: string, props: Record<string, unknown>, coordinates: [number, number, number]) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates }, properties: { type: 'earthquake', ...props } })

// Made-up reports beside the real Vanuatu one: a regional network's quake, a USGS report EMSC also has, a blast.
export const USGS_FEATURES = [
  USGS_VANUATU,
  usgsFeature('test-ak-1', { mag: 3.1, magType: 'ml', place: 'test place, Alaska', time: Date.parse('2026-11-29T00:10:00Z'), net: 'ak', tsunami: 0, status: 'automatic' }, [-150.1, 61.2, 35]),
  usgsFeature('test-us-simeulue', { mag: 3.9, magType: 'mb', place: 'test place, Indonesia', time: Date.parse('2026-11-29T00:41:06.5Z'), net: 'us', tsunami: 1, alert: 'yellow' }, [95.47, 2.62, 12]),
  usgsFeature('test-blast', { mag: 2.6, place: 'a quarry', time: Date.parse('2026-11-29T00:20:00Z'), net: 'us', type: 'quarry blast' }, [-117, 34, 0]),
]

export const usgsAround = usgsFeature('test-ak-2', { mag: 2.9, place: 'test place near Vanuatu', time: Date.parse('2026-11-20T00:00:00Z'), net: 'us' }, [169.9, -14.1, 30])

type Answer = { ok: boolean, status: number, json(): Promise<unknown> }

// The agencies' APIs as the fixtures answer them; `calls` records every URL asked.
export const fakeFetch = (calls: string[] = [], options: { failEmscNearby?: boolean } = {}) => async (url: string): Promise<Answer> => {
  calls.push(url)
  const answer = (body: unknown, status = 200): Answer => ({ ok: status < 400, status, json: async () => body })
  if (url.includes('earthquake.usgs.gov/fdsnws')) { return answer({ features: [usgsAround] }) }
  if (url.includes('earthquake.usgs.gov')) { return answer({ features: USGS_FEATURES }) }
  if (url.includes('/eventid/')) { return url.includes('us6000ue7w') ? answer([{ catalog: 'EMSC', eventid: '2096890', misfit: 1.2 }]) : answer({}, 404) }
  if (url.includes('seismicportal.eu/fdsnws') && url.includes('lat=')) { return options.failEmscNearby ? answer({}, 503) : answer({ features: [] }) }
  if (url.includes('seismicportal.eu/fdsnws')) { return answer({ features: [EMSC_VANUATU, EMSC_SIMEULUE] }) }
  return answer({}, 404)
}

export const IN_CODE_PROPS = ['id', 'time', 'updated', 'lat', 'lon', 'depthKm', 'magnitude', 'magnitudeType', 'region', 'place', 'alert', 'tsunami', 'significance', 'status', 'url']

// The world reduced to what both pipelines claim: entities, the keys they merged, quakes' properties, relations.
export const summaryOf = (world: { entities(): Array<{ id: string, type: string, aliases: string[], props: Record<string, unknown> }>, relations(): Array<{ type: string, from: string, to: string }> }) => ({
  entities: world.entities().map((e) => ({ id: e.id, aliases: [...e.aliases].sort(), ...(e.type === 'Quake' ? { props: Object.fromEntries(Object.entries(e.props).filter(([key]) => IN_CODE_PROPS.includes(key)).sort()) } : {}) })).sort((a, b) => a.id.localeCompare(b.id)),
  relations: world.relations().map((r) => `${r.type} ${r.from} ${r.to}`).sort(),
})

export const FROZEN = {
  entities: summaryOf({ entities: () => frozen.world.entities.map((e) => ({ ...e, type: e.id.slice(0, e.id.indexOf(':')) })), relations: () => [] }).entities,
  relations: [...frozen.world.relations].sort(),
  regions: frozen.regions,
  labels: frozen.labels,
}
