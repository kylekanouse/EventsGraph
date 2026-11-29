import { AxisSpec, FoundationSpec, ViewSpec } from './space/view'

// Seismic depth exaggerated so it reads at this scale: 700 km down is 40% of the way to the centre.
const DEPTH: AxisSpec = { property: 'depthKm', domain: [0, 700], range: [1, 0.6], label: 'Depth, km' }

const PACIFIC: number = 150

const DEPTHS = { values: [70, 300], labels: ['70 km', '300 km'] }

// Low saturation, so the data keeps the strong colours.
const EARTH: FoundationSpec[] = [
  { id: 'surface', primitive: 'surface', style: { color: '#0d2033', opacity: 0.55 } },
  { id: 'graticule', primitive: 'grid', generate: { step: 30 }, style: { color: '#30363d', opacity: 0.5 } },
  { id: 'coastlines', primitive: 'lines', asset: 'ne-110m-coastlines', style: { color: '#8fb3d9', opacity: 0.75 } },
  { id: 'plates', primitive: 'lines', asset: 'pb2002-boundaries', style: { color: '#b07d48', opacity: 0.6 } },
]

// Views by oracle and context, until sources and the operator declare them.
const BUILTIN_VIEWS: Record<string, ViewSpec[]> = {
  'quakes/live': [
    {
      id: 'table', label: 'Map table',
      space: { system: 'spherical', projection: 'table', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: DEPTH, centreLon: PACIFIC },
      scale: { metres: 1.5, height: 1.0 },
      foundation: [...EARTH, { id: 'depths', primitive: 'bands', generate: { ...DEPTHS, axis: 'radius' }, style: { color: '#6e7681', opacity: 0.5 } }],
      navigation: { desktop: 'orbit', headset: 'grab' },
    },
    {
      id: 'globe', label: 'Globe',
      space: { system: 'spherical', projection: 'globe', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: DEPTH, centreLon: PACIFIC },
      scale: { metres: 1.5, height: 1.2 },
      foundation: [...EARTH, { id: 'depths', primitive: 'shells', generate: DEPTHS, style: { color: '#6e7681', opacity: 0.35 } }],
      navigation: { desktop: 'orbit', headset: 'grab' },
    },
  ],
}

export const viewsFor = (oracle: string, context: string): ViewSpec[] => BUILTIN_VIEWS[`${oracle.toLowerCase()}/${context}`] ?? []

// `?view=<id>` picks one of a context's views; otherwise its first.
export const chooseView = (views: ViewSpec[], search: string): ViewSpec | undefined => {
  const wanted = new URLSearchParams(search).get('view')
  return views.find((view) => view.id === wanted) ?? views[0]
}
