import { ManifestContext, fieldKeys } from '../../contract'
import { Id, SceneRenderer, Unsubscribe } from '../engine/scene/SceneRenderer'

export const GLOBE_RADIUS: number = 260

// Real depths are a sliver of the radius at this scale; three times reads as depth without leaving the globe.
export const DEPTH_EXAGGERATION: number = 3

const EARTH_RADIUS_KM: number = 6371

// y is up, so the north pole is at the top; longitude 0 faces +z.
export const geoPosition = (lat: number, lon: number, depthKm: number = 0, radius: number = GLOBE_RADIUS): [number, number, number] => {
  const r = radius * Math.max(0.05, 1 - (Math.max(0, depthKm) / EARTH_RADIUS_KM) * DEPTH_EXAGGERATION)
  const phi = lat * Math.PI / 180, lambda = lon * Math.PI / 180
  return [r * Math.cos(phi) * Math.sin(lambda), r * Math.sin(phi), r * Math.cos(phi) * Math.cos(lambda)]
}

// Until the meta-model has a position role, a context that declares `lat` and `lon` node fields is taken as
// geographic, and `depthKm`, when present, as depth below the surface.
export const declaresGeo = (context: ManifestContext | undefined): boolean => {
  const keys = fieldKeys(context?.fields?.node) ?? []
  return keys.includes('lat') && keys.includes('lon')
}

export interface GeoPinning {
  setEnabled(enabled: boolean): void
  dispose(): void
}

/**
 * geoPinning
 *
 * @description Pins each node that carries a latitude and longitude at its place on a globe, and moves it when they
 *              change; nodes without them stay in the force layout, so they settle among the pinned ones they link to.
 */

export const geoPinning = (renderer: Pick<SceneRenderer, 'record' | 'nodes' | 'pinAt' | 'on'>): GeoPinning => {

  let enabled = false
  const placed = new Map<Id, string>()

  const place = (id: Id): void => {
    const attrs = renderer.record(id)?.attrs
    const lat = attrs?.lat, lon = attrs?.lon, depth = attrs?.depthKm
    if (typeof lat !== 'number' || typeof lon !== 'number') { return }
    const depthKm = typeof depth === 'number' ? depth : 0
    const at = `${lat},${lon},${depthKm}`
    if (placed.get(id) === at) { return }
    placed.set(id, at)
    renderer.pinAt(id, ...geoPosition(lat, lon, depthKm))
  }

  const placeAll = (): void => {
    placed.clear()
    for (const handle of renderer.nodes()) { place(handle.id) }
  }

  const offs: Unsubscribe[] = [
    renderer.on('loaded', () => { if (enabled) { placeAll() } }),
    renderer.on('changed', ({ changes }) => {
      if (!enabled) { return }
      changes.removedNodes.forEach((id) => placed.delete(id))
      ;[...changes.addedNodes, ...changes.updatedNodes].forEach(place)
    }),
  ]

  return {
    setEnabled: (on: boolean): void => {
      enabled = on
      if (on) { placeAll() } else { placed.clear() }
    },
    dispose: (): void => { offs.forEach((off) => off()) },
  }
}
