import { LayerSpec, kindLayer } from '../viewmodel/Layers'
import { AxisSpec, FoundationSpec, ViewSpec } from './space/view'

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

const QUAKE = 'Quake'

const USGS_CREDIT = 'Earthquakes: USGS (U.S. public domain)'
const EMSC_CREDIT = 'Earthquakes: EMSC-CSEM (CC BY 4.0)'

const QUAKE_LAYERS: LayerSpec[] = [
  { id: kindLayer(QUAKE), label: 'Earthquakes', select: { kind: QUAKE }, filter: { property: 'magnitude', label: 'Magnitude at least', domain: [2.5, 8], step: 0.1 } },
  { id: 'agencies:both', label: 'both agencies', parent: kindLayer(QUAKE), select: { kind: QUAKE, where: { lens: 'both' } }, attribution: [USGS_CREDIT, EMSC_CREDIT] },
  { id: 'agencies:emsc', label: 'EMSC only', parent: kindLayer(QUAKE), select: { kind: QUAKE, where: { lens: 'emsc' } }, attribution: [EMSC_CREDIT] },
  { id: 'agencies:usgs', label: 'USGS only', parent: kindLayer(QUAKE), select: { kind: QUAKE, where: { lens: 'usgs' } }, attribution: [USGS_CREDIT] },
  { id: 'relation:inRegion', label: 'Quake to region', of: 'links', select: { kind: 'inRegion' } },
  { id: 'relation:locatedBy', label: 'Located by', of: 'links', select: { kind: 'locatedBy' } },
  { id: 'drops', label: 'Drop lines', hint: 'surface to hypocentre', band: 'derived', derive: 'dropLine', select: { kind: QUAKE }, style: { color: '#8b949e', opacity: 0.45 } },
]

const AGENCY_LABELS = { lens: { both: 'Both agencies', emsc: 'EMSC only', usgs: 'USGS only' } }

// Views by oracle and context, until sources and the operator declare them.
const BUILTIN_VIEWS: Record<string, ViewSpec[]> = {
  'quakes/live': [
    {
      id: 'table', label: 'Map table',
      space: { system: 'spherical', projection: 'table', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: DEPTH, centreLon: PACIFIC },
      scale: { metres: 1.5, height: 1.0 },
      foundation: [...EARTH, { id: 'depths', label: 'Depth bands 70 · 300 km', primitive: 'bands', generate: { ...DEPTHS, axis: 'radius' }, style: { color: '#6e7681', opacity: 0.5 } }],
      layers: QUAKE_LAYERS,
      valueLabels: AGENCY_LABELS,
      navigation: { desktop: 'orbit', headset: 'grab' },
    },
    {
      id: 'globe', label: 'Globe',
      space: { system: 'spherical', projection: 'globe', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: DEPTH, centreLon: PACIFIC },
      scale: { metres: 1.5, height: 1.2 },
      foundation: [...EARTH, { id: 'depths', label: 'Depth shells 70 · 300 km', primitive: 'shells', generate: DEPTHS, style: { color: '#6e7681', opacity: 0.35 } }],
      layers: QUAKE_LAYERS,
      valueLabels: AGENCY_LABELS,
      navigation: { desktop: 'orbit', headset: 'grab' },
    },
  ],
}

export const viewsFor = (oracle: string, context: string): ViewSpec[] => BUILTIN_VIEWS[`${oracle.toLowerCase()}/${context}`] ?? []

// `?view=<id>` picks one of a context's views, then the one the viewer last used, then the first.
export const chooseView = (views: ViewSpec[], search: string, remembered?: string): ViewSpec | undefined => {
  const wanted = new URLSearchParams(search).get('view')
  return views.find((view) => view.id === wanted) ?? views.find((view) => view.id === remembered) ?? views[0]
}
