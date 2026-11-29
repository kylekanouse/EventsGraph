// Builds the foundation catalogue's line assets: coastlines from Natural Earth 1:110m (via world-atlas) and plate
// boundaries from PB2002 (via fraxen/tectonicplates), as [lon, lat] polylines under public/assets/foundation/.
// Usage: node scripts/build-foundation.mjs [folder holding land-110m.json and PB2002_boundaries.json]
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const SOURCES = {
  land: { file: 'land-110m.json', url: 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/land-110m.json' },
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

// Every arc of the land topology is a stretch of coastline. Arcs are quantised and delta-encoded.
const coastlines = (topo) => {
  const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate
  return topo.arcs.map((arc) => {
    let x = 0, y = 0
    return arc.flatMap(([dx, dy]) => { x += dx; y += dy; return [round(x * sx + tx), round(y * sy + ty)] })
  }).filter((line) => line.length >= 4)
}

const boundaries = (geojson) => geojson.features.flatMap((feature) => {
  const g = feature.geometry
  const parts = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : []
  return parts.map((part) => part.flatMap(([lon, lat]) => [round(lon), round(lat)])).filter((line) => line.length >= 4)
})

const write = async (name, credit, licence, lines) => {
  const points = lines.reduce((sum, line) => sum + line.length / 2, 0)
  await writeFile(path.join(OUT, name), JSON.stringify({ credit, licence, lines }))
  console.log(`${name}: ${lines.length} lines, ${points} points`)
}

const folder = process.argv[2]
await mkdir(OUT, { recursive: true })
await write('ne-110m-coastlines.json', 'Coastlines: Natural Earth', 'public domain', coastlines(await read(SOURCES.land, folder)))
await write('pb2002-boundaries.json', 'Plate boundaries: Peter Bird (2003), PB2002; conversion by Hugo Ahlenius, Nordpil', 'ODC-By 1.0', boundaries(await read(SOURCES.plates, folder)))
