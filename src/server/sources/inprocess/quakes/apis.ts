import { QuakeRecord, fromEmsc, fromUsgs, translateFeatures } from './records'

export interface NearbyQuery {
  lat: number
  lon: number
  radiusKm: number
  since: number
}

export interface EventIdAnswer {
  // EMSC's realtime-catalogue id for the event, or null when EventID found no EMSC counterpart.
  emscSourceId: string | null
  misfit?: number
}

// What the quakes oracle asks of the two agencies. Answers are already translated into QuakeRecords.
export interface QuakeApis {
  usgsRecent(): Promise<QuakeRecord[]>
  emscRecent(since: number): Promise<QuakeRecord[]>
  usgsNearby(query: NearbyQuery): Promise<QuakeRecord[]>
  emscNearby(query: NearbyQuery): Promise<QuakeRecord[]>
  eventIdForUsgs(usgsId: string): Promise<EventIdAnswer>
}

export type Fetch = (url: string, init: { headers: Record<string, string>, signal: AbortSignal }) => Promise<{ ok: boolean, status: number, json(): Promise<unknown> }>

const USGS = 'https://earthquake.usgs.gov'
const EMSC = 'https://www.seismicportal.eu'

const MIN_MAGNITUDE: number = 2.5
const MAX_RESULTS: number = 500
const KM_PER_DEGREE: number = 111.195

const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, '')

/**
 * httpQuakeApis
 *
 * @description The USGS and EMSC public APIs over HTTP. Every URL is built here from fixed hosts; only numbers and
 *              ids already parsed from the agencies' own answers are put into them.
 */

export const httpQuakeApis = (fetch: Fetch = globalThis.fetch as unknown as Fetch, timeoutMs: number = 10000): QuakeApis => {

  const get = async (url: string): Promise<unknown> => {
    const response = await fetch(url, { headers: { 'User-Agent': 'events-graph', Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
    if (!response.ok) { throw Object.assign(new Error(`${new URL(url).host} answered ${response.status}`), { status: response.status }) }
    return response.json()
  }

  const usgsQuery = (q: NearbyQuery): string => `${USGS}/fdsnws/event/1/query?format=geojson&latitude=${q.lat}&longitude=${q.lon}`
    + `&maxradiuskm=${q.radiusKm}&starttime=${iso(q.since)}&minmagnitude=${MIN_MAGNITUDE}&orderby=time&limit=${MAX_RESULTS}`

  const emscQuery = (params: string): string => `${EMSC}/fdsnws/event/1/query?format=json&minmag=${MIN_MAGNITUDE}&limit=${MAX_RESULTS}&orderby=time&${params}`

  return {
    // The summary feed rather than a query: USGS caches it for a minute, so polling it costs them least.
    usgsRecent: async () => translateFeatures(await get(`${USGS}/earthquakes/feed/v1.0/summary/2.5_day.geojson`), fromUsgs).records,
    emscRecent: async (since) => translateFeatures(await get(emscQuery(`start=${iso(since)}`)), fromEmsc).records,
    usgsNearby: async (q) => translateFeatures(await get(usgsQuery(q)), fromUsgs).records,
    emscNearby: async (q) => translateFeatures(await get(emscQuery(`lat=${q.lat}&lon=${q.lon}&maxradius=${(q.radiusKm / KM_PER_DEGREE).toFixed(3)}&start=${iso(q.since)}`)), fromEmsc).records,
    eventIdForUsgs: async (usgsId) => {
      let answer: unknown
      try {
        answer = await get(`${EMSC}/eventid/api/convert?source_id=${encodeURIComponent(usgsId)}&source_catalog=USGS&out_catalog=EMSC&format=json`)
      } catch (err) {
        // EventID answers 404 when it finds no counterpart.
        if ((err as { status?: number }).status === 404) { return { emscSourceId: null } }
        throw err
      }
      const first = Array.isArray(answer) ? answer.find((entry) => entry && typeof entry === 'object' && (entry as { catalog?: unknown }).catalog === 'EMSC') as { eventid?: unknown, misfit?: unknown } | undefined : undefined
      if (!first || (typeof first.eventid !== 'string' && typeof first.eventid !== 'number')) { return { emscSourceId: null } }
      return { emscSourceId: String(first.eventid), ...(typeof first.misfit === 'number' ? { misfit: first.misfit } : {}) }
    },
  }
}
