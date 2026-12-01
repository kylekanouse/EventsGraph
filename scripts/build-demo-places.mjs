// Builds src/server/sources/inprocess/supplynetwork/data/places.json for the supply network demo from Natural Earth
// v5.1.2 (public domain), pinned through jsDelivr's mirror of nvkelso/natural-earth-vector:
//   ne_10m_populated_places_simple  7,342 features; name, adm0name, adm0_a3, latitude, longitude, pop_max
//   ne_10m_ports                    1,081 features; name, scalerank (3 = largest); no country, so the nearest place gives it
//   ne_10m_airports                   893 features; name, type, scalerank; only types containing "major" are kept
//   ne_50m_admin_0_countries          242 features; ADM0_A3 and REGION_WB (World Bank region) per country
// Air hubs are named after their nearest place, not the airport, because airport names often name people.
// Usage: node scripts/build-demo-places.mjs [folder holding the four .geojson files]
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const VERSION = 'v5.1.2'

const SOURCES = ['ne_10m_populated_places_simple', 'ne_10m_ports', 'ne_10m_airports', 'ne_50m_admin_0_countries']
  .map((name) => ({ name, file: `${name}.geojson`, url: `https://cdn.jsdelivr.net/gh/nvkelso/natural-earth-vector@${VERSION}/geojson/${name}.geojson` }))

const OUT = path.resolve('src/server/sources/inprocess/supplynetwork/data/places.json')

// The hubs the demo's storylines and operator controls name; the build fails if any is missing.
const GUARANTEED = ['Rotterdam', 'Hamburg', 'Shanghai', 'Singapore', 'Dubai', 'Los Angeles', 'New York', 'Santos']

const REGIONS = {
  'Europe & Central Asia': 'europe',
  'North America': 'north-america',
  'Latin America & Caribbean': 'latin-america',
  'East Asia & Pacific': 'east-asia',
  'South Asia': 'south-asia',
  'Middle East & North Africa': 'mena',
  'Sub-Saharan Africa': 'africa',
}

// Places whose country the 1:50m countries file does not list.
const MISSING_COUNTRIES = { SSD: 'africa', GIB: 'europe', SJM: 'europe', TKL: 'east-asia' }

const MIN_POPULATION = 20000

const read = async (source, folder) => {
  if (folder) { return JSON.parse(await readFile(path.join(folder, source.file), 'utf8')) }
  const res = await fetch(source.url)
  if (!res.ok) { throw new Error(`${source.url} answered ${res.status}`) }
  return res.json()
}

const round = (n) => Math.round(n * 100) / 100

const slug = (name) => name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

const km = (aLat, aLon, bLat, bLon) => {
  const rad = Math.PI / 180, dLat = (bLat - aLat) * rad, dLon = (bLon - aLon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(h))
}

const folder = process.argv[2]
const [placesGeo, portsGeo, airportsGeo, countriesGeo] = await Promise.all(SOURCES.map((source) => read(source, folder)))

const regionOf = new Map(countriesGeo.features.map((f) => [f.properties.ADM0_A3, REGIONS[f.properties.REGION_WB]]))
Object.entries(MISSING_COUNTRIES).forEach(([code, region]) => regionOf.set(code, region))

const allPlaces = placesGeo.features.map((f) => ({
  name: f.properties.name, country: f.properties.adm0name, region: regionOf.get(f.properties.adm0_a3),
  lat: f.properties.latitude, lon: f.properties.longitude, population: f.properties.pop_max,
})).filter((p) => p.region)

const nearest = (lat, lon) => allPlaces.reduce((best, p) => {
  const d = km(lat, lon, p.lat, p.lon)
  return d < best.d ? { p, d } : best
}, { p: allPlaces[0], d: Infinity }).p

const keys = new Set()
const uniqueKey = (base) => {
  let key = base, n = 2
  while (keys.has(key)) { key = `${base}-${n++}` }
  keys.add(key)
  return key
}

const byName = new Map()
portsGeo.features.forEach((f) => {
  const before = byName.get(f.properties.name)
  if (!before || f.properties.scalerank < before.properties.scalerank) { byName.set(f.properties.name, f) }
})
const ports = [...byName.values()].sort((a, b) => a.properties.scalerank - b.properties.scalerank || a.properties.name.localeCompare(b.properties.name))
const missing = GUARANTEED.filter((name) => !byName.has(name))
if (missing.length) { throw new Error(`guaranteed hubs missing from ne_10m_ports: ${missing.join(', ')}`) }

const seaHubs = [...GUARANTEED.map((name) => byName.get(name)), ...ports.filter((f) => !GUARANTEED.includes(f.properties.name))].map((f) => {
  const [lon, lat] = f.geometry.coordinates, place = nearest(lat, lon)
  return [uniqueKey(slug(f.properties.name)), f.properties.name, place.country, place.region, round(lat), round(lon), 'sea', f.properties.scalerank]
})

const airHubs = airportsGeo.features.filter((f) => /major/.test(f.properties.type ?? ''))
  .sort((a, b) => a.properties.scalerank - b.properties.scalerank || a.properties.name.localeCompare(b.properties.name))
  .map((f) => {
    const [lon, lat] = f.geometry.coordinates, place = nearest(lat, lon)
    return [uniqueKey(`${slug(place.name)}-air`), `${place.name} Airport`, place.country, place.region, round(lat), round(lon), 'air', f.properties.scalerank]
  })

const places = allPlaces.filter((p) => p.population >= MIN_POPULATION)
  .sort((a, b) => b.population - a.population)
  .map((p) => [p.name, p.country, p.region, round(p.lat), round(p.lon), p.population])

await mkdir(path.dirname(OUT), { recursive: true })
const body = JSON.stringify({
  source: `Natural Earth ${VERSION}: 10m populated places (simple), 10m ports, 10m airports, 50m admin 0 countries (public domain)`,
  guaranteed: GUARANTEED.map(slug),
  places,
  hubs: [...seaHubs, ...airHubs],
})
await writeFile(OUT, body + '\n')
console.log(`places.json: ${places.length} places, ${seaHubs.length} sea hubs, ${airHubs.length} air hubs, ${Math.round(body.length / 1024)} KB`)
