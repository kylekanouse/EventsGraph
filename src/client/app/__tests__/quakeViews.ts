import { Asset, AxisSpec, CompleteView, FoundationSpec } from '../../../contract'

// A map table and a globe shaped like the ones the quakes oracle declares, for the client's own tests.
const DEPTH: AxisSpec = { property: 'depthKm', domain: [0, 700], range: [1, 0.6], label: 'Depth', unit: 'km' }

const DEPTHS = { values: [70, 300], labels: ['70 km', '300 km'] }

const EARTH: FoundationSpec[] = [
  { id: 'plates', label: 'Plate boundaries', primitive: 'lines', asset: 'pb2002-boundaries', style: { color: '#b07d48', opacity: 0.6 } },
  { id: 'coastlines', label: 'Coastlines', primitive: 'lines', asset: 'ne-110m-coastlines', style: { color: '#8fb3d9', opacity: 0.75 } },
  { id: 'graticule', label: 'Graticule 30°', primitive: 'grid', generate: { step: 30 }, style: { color: '#30363d', opacity: 0.5 } },
  { id: 'surface', label: 'Surface', primitive: 'surface', style: { color: '#0d2033', opacity: 0.55 } },
]

const drops = { id: 'drops', label: 'Drop lines', band: 'derived' as const, derive: 'dropLine' as const, select: { type: 'Quake' }, style: { color: '#8b949e', opacity: 0.45 } }

export const quakeViews = (): CompleteView[] => [
  {
    id: 'table', label: 'Map table', space: { system: 'spherical', projection: 'table', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: DEPTH, centreLon: 150 },
    scale: { metres: 1.5, height: 1.0 },
    foundation: [...EARTH, { id: 'depths', label: 'Depth bands', primitive: 'bands', generate: { ...DEPTHS, axis: 'radius' } }],
    layers: [drops], navigation: { desktop: 'orbit', headset: 'grab' },
  },
  {
    id: 'globe', label: 'Globe', space: { system: 'spherical', projection: 'globe', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: DEPTH, centreLon: 150 },
    scale: { metres: 1.5, height: 1.2 },
    foundation: [...EARTH, { id: 'depths', label: 'Depth shells', primitive: 'shells', generate: DEPTHS }],
    layers: [drops], navigation: { desktop: 'orbit', headset: 'grab' },
  },
]

export const quakeAssets: Asset[] = [
  { id: 'ne-110m-coastlines', primitive: 'lines', file: 'assets/foundation/ne-110m-coastlines.json', credit: 'Coastlines: Natural Earth', licence: 'public domain' },
  { id: 'pb2002-boundaries', primitive: 'lines', file: 'assets/foundation/pb2002-boundaries.json', credit: 'Plate boundaries: Peter Bird (2003), PB2002', licence: 'ODC-By 1.0' },
]
