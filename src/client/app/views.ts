import { AxisSpec, ViewSpec } from './space/view'

// Seismic depth exaggerated so it reads at this scale: 700 km down is 40% of the way to the centre.
const DEPTH: AxisSpec = { property: 'depthKm', domain: [0, 700], range: [1, 0.6], label: 'Depth, km' }

const PACIFIC: number = 150

// Views by oracle and context, until sources and the operator declare them.
const BUILTIN_VIEWS: Record<string, ViewSpec[]> = {
  'quakes/live': [
    {
      id: 'table', label: 'Map table',
      space: { system: 'spherical', projection: 'table', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: DEPTH, centreLon: PACIFIC },
      scale: { metres: 1.5, height: 1.0 },
      navigation: { desktop: 'orbit', headset: 'grab' },
    },
    {
      id: 'globe', label: 'Globe',
      space: { system: 'spherical', projection: 'globe', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: DEPTH, centreLon: PACIFIC },
      scale: { metres: 1.5, height: 1.2 },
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
