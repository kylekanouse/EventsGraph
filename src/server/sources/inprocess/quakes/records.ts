import { z } from 'zod'

export type Agency = 'usgs' | 'emsc'

export const AGENCIES: Agency[] = ['usgs', 'emsc']

export const AGENCY_LABEL: Record<Agency, string> = { usgs: 'USGS', emsc: 'EMSC' }

// One agency's report of an earthquake, in Events Graph's terms: times in ms since the epoch, depth in km below the
// surface, whatever the agency's own conventions.
export interface QuakeRecord {
  agency: Agency
  id: string
  // EMSC's id in its realtime catalogue, which EventID answers with.
  sourceId?: string
  time: number
  updated?: number
  lat: number
  lon: number
  depthKm: number
  magnitude: number
  magnitudeType?: string
  region?: string
  place?: string
  alert?: string
  tsunami?: boolean
  significance?: number
  status?: string
  locator?: string
  url?: string
}

const Num = z.number().finite()

const UsgsFeature = z.object({
  id: z.string().min(1).max(100),
  geometry: z.object({ coordinates: z.tuple([Num, Num, Num]).rest(z.unknown()) }),
  properties: z.object({
    mag: Num,
    magType: z.string().nullish(),
    place: z.string().nullish(),
    time: Num,
    updated: Num.nullish(),
    url: z.string().nullish(),
    alert: z.string().nullish(),
    tsunami: z.number().nullish(),
    sig: z.number().nullish(),
    status: z.string().nullish(),
    net: z.string().nullish(),
    type: z.string().nullish(),
  }),
})

const EmscFeature = z.object({
  id: z.string().min(1).max(100),
  properties: z.object({
    unid: z.string().min(1).max(100),
    source_id: z.union([z.string(), z.number()]).nullish(),
    time: z.string(),
    lastupdate: z.string().nullish(),
    lat: Num,
    lon: Num,
    // Positive down; the feature's third coordinate is negative down, so it is not read.
    depth: Num,
    mag: Num,
    magtype: z.string().nullish(),
    flynn_region: z.string().nullish(),
    auth: z.string().nullish(),
    evtype: z.string().nullish(),
  }),
})

const optional = <T>(value: T | null | undefined): T | undefined => value === null || value === undefined ? undefined : value

const parseTime = (value: string | null | undefined): number | undefined => {
  if (!value) { return undefined }
  const ms = Date.parse(value)
  return Number.isFinite(ms) ? ms : undefined
}

export const fromUsgs = (raw: unknown): QuakeRecord | undefined => {
  const parsed = UsgsFeature.safeParse(raw)
  if (!parsed.success) { return undefined }
  const { id, geometry: { coordinates: [lon, lat, depth] }, properties: p } = parsed.data
  if (p.type && p.type !== 'earthquake') { return undefined }
  return {
    agency: 'usgs', id, time: p.time, updated: optional(p.updated), lat, lon, depthKm: depth, magnitude: p.mag,
    magnitudeType: optional(p.magType), place: optional(p.place), alert: optional(p.alert), tsunami: p.tsunami === 1,
    significance: optional(p.sig), status: optional(p.status), locator: optional(p.net), url: optional(p.url),
  }
}

export const fromEmsc = (raw: unknown): QuakeRecord | undefined => {
  const parsed = EmscFeature.safeParse(raw)
  if (!parsed.success) { return undefined }
  const p = parsed.data.properties
  const time = parseTime(p.time)
  if (time === undefined) { return undefined }
  return {
    agency: 'emsc', id: p.unid, sourceId: p.source_id === null || p.source_id === undefined ? undefined : String(p.source_id),
    time, updated: parseTime(p.lastupdate), lat: p.lat, lon: p.lon, depthKm: p.depth, magnitude: p.mag,
    magnitudeType: optional(p.magtype), region: optional(p.flynn_region), status: optional(p.evtype), locator: optional(p.auth),
  }
}

// Features of a GeoJSON answer, translated; features that do not parse are dropped and counted.
export const translateFeatures = (json: unknown, translate: (raw: unknown) => QuakeRecord | undefined): { records: QuakeRecord[], dropped: number } => {
  const features = (json as { features?: unknown } | null)?.features
  if (!Array.isArray(features)) { throw new Error('the answer has no features list') }
  const records: QuakeRecord[] = []
  features.forEach((feature) => {
    const record = translate(feature)
    if (record) { records.push(record) }
  })
  return { records, dropped: features.length - records.length }
}

// USGS ComCat lists its "US" contributor as "aka GS, NEIC, ADMIN, OFFICIAL"; EMSC names the same centre NEIC. Only
// that alias is known to hold, so every other code stays namespaced by the agency that reported it.
const NEIC_ALIASES: Record<Agency, string[]> = { usgs: ['us', 'gs', 'neic', 'admin', 'official'], emsc: ['neic'] }

export const locatorKey = (agency: Agency, code: string): string =>
  NEIC_ALIASES[agency].includes(code.toLowerCase()) ? 'NEIC' : `${agency}/${code}`

export const locatorLabel = (key: string): string =>
  key === 'NEIC' ? 'USGS NEIC' : key.toLowerCase() === 'emsc/emsc' ? 'EMSC (own solution)'
    : key.startsWith('usgs/') ? `${key.slice(5)} (USGS network)` : key.slice(key.indexOf('/') + 1)

export const titleCase = (text: string): string => text.toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase())
