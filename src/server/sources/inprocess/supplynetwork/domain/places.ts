import { Place, REGIONS, RegionKey } from './model'

// The tuples scripts/build-demo-places.mjs writes.
export type PlaceRow = [name: string, country: string, region: string, lat: number, lon: number, population: number]

export type HubRow = [key: string, name: string, country: string, region: string, lat: number, lon: number, mode: string, rank: number]

// The hubs storylines and operator controls name, as scripts/build-demo-places.mjs keys them; the build fails if
// Natural Earth lacks one.
export const GUARANTEED_HUBS: string[] = ['rotterdam', 'hamburg', 'shanghai', 'singapore', 'dubai', 'los-angeles', 'new-york', 'santos']

export interface PlacesData {
  source: string
  guaranteed: string[]
  places: PlaceRow[]
  hubs: HubRow[]
}

export interface HubPlace extends Place {
  key: string
  mode: 'sea' | 'air'
  // Natural Earth's scale rank: 3 is the largest.
  rank: number
  guaranteed: boolean
}

export interface Places {
  places: Place[]
  hubs: HubPlace[]
  guaranteed: string[]
}

const isRegion = (value: string): value is RegionKey => value in REGIONS

export const readPlaces = (data: PlacesData): Places => {
  const guaranteed = new Set(data.guaranteed)
  return {
    places: data.places.filter(([, , region]) => isRegion(region))
      .map(([name, country, region, lat, lon, population]) => ({ name, country, region: region as RegionKey, lat, lon, population })),
    hubs: data.hubs.filter(([, , , region]) => isRegion(region)).map(([key, name, country, region, lat, lon, mode, rank]) => ({
      key, name, country, region: region as RegionKey, lat, lon, population: 0, mode: mode === 'air' ? 'air' : 'sea', rank, guaranteed: guaranteed.has(key),
    })),
    guaranteed: data.guaranteed,
  }
}

export const km = (a: { lat: number, lon: number }, b: { lat: number, lon: number }): number => {
  const rad = Math.PI / 180, dLat = (b.lat - a.lat) * rad, dLon = (b.lon - a.lon) * rad
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
}

export const slug = (name: string): string =>
  name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site'
