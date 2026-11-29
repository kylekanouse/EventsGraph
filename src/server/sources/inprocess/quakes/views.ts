import { AxisSpec, FoundationSpec, LayerSpec, ViewSpec, relationLayer, typeLayer } from '../../../../contract'
import { QUAKE } from './projection'

// Seismic depth exaggerated so it reads at this scale: 700 km down is 40% of the way to the centre.
const DEPTH: AxisSpec = { property: 'depthKm', domain: [0, 700], range: [1, 0.6], label: 'Depth', unit: 'km' }

const PACIFIC: number = 150

const DEPTHS = { values: [70, 300], labels: ['70 km', '300 km'] }

// Low saturation, so the data keeps the strong colours.
const EARTH: FoundationSpec[] = [
  { id: 'plates', label: 'Plate boundaries', primitive: 'lines', asset: 'pb2002-boundaries', style: { color: '#b07d48', opacity: 0.6 } },
  { id: 'coastlines', label: 'Coastlines', primitive: 'lines', asset: 'ne-110m-coastlines', style: { color: '#8fb3d9', opacity: 0.75 } },
  { id: 'graticule', label: 'Graticule 30°', primitive: 'grid', generate: { step: 30 }, style: { color: '#30363d', opacity: 0.5 } },
  { id: 'surface', label: 'Surface', primitive: 'surface', style: { color: '#0d2033', opacity: 0.55 } },
]

const USGS_CREDIT = 'Earthquakes: USGS (U.S. public domain)'
const EMSC_CREDIT = 'Earthquakes: EMSC-CSEM (CC BY 4.0)'

const LAYERS: LayerSpec[] = [
  { id: typeLayer(QUAKE), filter: { property: 'magnitude', label: 'Magnitude at least', domain: [2.5, 8], step: 0.1 } },
  { id: 'agencies:both', label: 'both agencies', parent: typeLayer(QUAKE), select: { type: QUAKE, where: { lens: 'both' } }, attribution: [USGS_CREDIT, EMSC_CREDIT] },
  { id: 'agencies:emsc', label: 'EMSC only', parent: typeLayer(QUAKE), select: { type: QUAKE, where: { lens: 'emsc' } }, attribution: [EMSC_CREDIT] },
  { id: 'agencies:usgs', label: 'USGS only', parent: typeLayer(QUAKE), select: { type: QUAKE, where: { lens: 'usgs' } }, attribution: [USGS_CREDIT] },
  { id: relationLayer('inRegion'), label: 'Quake to region' },
  { id: relationLayer('locatedBy'), label: 'Located by' },
  { id: 'drops', label: 'Drop lines', hint: 'surface to hypocentre', band: 'derived', derive: 'dropLine', select: { type: QUAKE }, style: { color: '#8b949e', opacity: 0.45 } },
]

const spherical = (projection: 'table' | 'globe'): ViewSpec['space'] =>
  ({ system: 'spherical', projection, lat: { property: 'lat' }, lon: { property: 'lon' }, radius: DEPTH, centreLon: PACIFIC })

// A map table first, then a globe; both tabletops in a headset.
export const QUAKE_VIEWS: ViewSpec[] = [
  {
    id: 'table', label: 'Map table', space: spherical('table'), scale: { metres: 1.5, height: 1.0 },
    foundation: [...EARTH, { id: 'depths', label: 'Depth bands 70 · 300 km', primitive: 'bands', generate: { ...DEPTHS, axis: 'radius' }, style: { color: '#6e7681', opacity: 0.5 } }],
    layers: LAYERS,
    navigation: { desktop: 'orbit', headset: 'grab' },
  },
  {
    id: 'globe', label: 'Globe', space: spherical('globe'), scale: { metres: 1.5, height: 1.2 },
    foundation: [...EARTH, { id: 'depths', label: 'Depth shells 70 · 300 km', primitive: 'shells', generate: DEPTHS, style: { color: '#6e7681', opacity: 0.35 } }],
    layers: LAYERS,
    navigation: { desktop: 'orbit', headset: 'grab' },
  },
]
