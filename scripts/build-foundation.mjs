// Builds the foundation catalogue's assets under public/assets/foundation/: coastlines, land and country borders from
// Natural Earth 1:110m (via world-atlas), and plate boundaries from PB2002 (via fraxen/tectonicplates). Lines are
// [lon, lat] polylines; land is polygons, each a list of rings, the first its outline and the rest its holes.
// Usage: node scripts/build-foundation.mjs [folder holding land-110m.json, countries-110m.json and PB2002_boundaries.json]
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const SOURCES = {
  land: { file: 'land-110m.json', url: 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json' },
  countries: { file: 'countries-110m.json', url: 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-110m.json' },
  plates: { file: 'PB2002_boundaries.json', url: 'https://raw.githubusercontent.com/fraxen/tectonicplates/master/GeoJSON/PB2002_boundaries.json' },
}

const OUT = path.resolve('public/assets/foundation')

const read = async (source, folder) => {
  if (folder) { return JSON.parse(await readFile(path.join(folder, source.file), 'utf8')) }
  const res = await fetch(source.url)
  if (!res.ok) { throw new Error(`${source.url} answered ${res.status}`) }
  return res.json()
}

const round = (n) => Math.round(n * 100) / 100

// Arcs are quantised and delta-encoded; an index ~i in a ring is arc i reversed.
const decodeArcs = (topo) => {
  const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate
  return topo.arcs.map((arc) => {
    let x = 0, y = 0
    return arc.map(([dx, dy]) => { x += dx; y += dy; return [round(x * sx + tx), round(y * sy + ty)] })
  })
}

const flat = (points) => points.flat()

// Every arc of the land topology is a stretch of coastline.
const coastlines = (topo) => decodeArcs(topo).map(flat).filter((line) => line.length >= 4)

const land = (topo) => {
  const arcs = decodeArcs(topo)
  const ring = (indices) => indices.flatMap((i, k) => {
    const points = i < 0 ? [...arcs[~i]].reverse() : arcs[i]
    return k ? points.slice(1) : points
  })
  return topo.objects.land.geometries.flatMap((g) => g.type === 'Polygon' ? [g.arcs] : g.type === 'MultiPolygon' ? g.arcs : [])
    .map((polygon) => polygon.map((indices) => flat(ring(indices))).filter((r) => r.length >= 8))
    .filter((polygon) => polygon.length)
}

// A border is an arc two countries share; an arc only one country uses is coast.
const borders = (topo) => {
  const arcs = decodeArcs(topo), owners = new Map()
  topo.objects.countries.geometries.forEach((g, country) => {
    const rings = g.type === 'Polygon' ? g.arcs : g.type === 'MultiPolygon' ? g.arcs.flat() : []
    rings.flat().forEach((i) => {
      const arc = i < 0 ? ~i : i
      owners.set(arc, (owners.get(arc) ?? new Set()).add(country))
    })
  })
  return [...owners].filter(([, countries]) => countries.size > 1).map(([arc]) => flat(arcs[arc])).filter((line) => line.length >= 4)
}

const boundaries = (geojson) => geojson.features.flatMap((feature) => {
  const g = feature.geometry
  const parts = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
  return parts.map((part) => part.flatMap(([lon, lat]) => [round(lon), round(lat)])).filter((line) => line.length >= 4)
})

const write = async (name, credit, licence, body) => {
  const [key, items] = Object.entries(body)[0]
  const points = items.flat(2).length / 2
  await writeFile(path.join(OUT, name), JSON.stringify({ credit, licence, ...body }))
  console.log(`${name}: ${items.length} ${key}, ${points} points`)
}

const folder = process.argv[2]
await mkdir(OUT, { recursive: true })
const landTopology = await read(SOURCES.land, folder)
await write('ne-110m-coastlines.json', 'Coastlines: Natural Earth', 'public domain', { lines: coastlines(landTopology) })
await write('ne-110m-land.json', 'Land: Natural Earth', 'public domain', { areas: land(landTopology) })
await write('ne-110m-borders.json', 'Country borders: Natural Earth', 'public domain', { lines: borders(await read(SOURCES.countries, folder)) })
await write('pb2002-boundaries.json', 'Plate boundaries: Peter Bird (2003), PB2002; conversion by Hugo Ahlenius, Nordpil', 'ODC-By 1.0', { lines: boundaries(await read(SOURCES.plates, folder)) })
