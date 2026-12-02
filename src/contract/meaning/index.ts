import { COORDINATES, Coordinate, Direction, FieldDescriptor, HEALTH_SEVERITY, Health, KindMagnitude, Outcome, Salience, SalienceRule, meaningOf } from '../semantics'
import { FACETS, Facet, Ingredient } from '../facets'
import type { Provenance } from '../provenance'

// FNV-1a over UTF-16 code units: the same name gives the same number in every browser and on the server.
const fnv1a = (text: string): number => {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash
}

// The identity palette's size, fixed by the language: every theme gives each slot a value, so a theme changes how a
// type looks and never which slot it is in.
export const IDENTITY_SLOTS: number = 8

/**
 * identitySlot
 *
 * @description A type's or nominal value's place, from 1 to `size`, in the theme's identity palette and voice set:
 *              its declared slot, else a stable hash of its name. Never arrival order, so it looks the same
 *              tomorrow and in another view (Principle 5).
 */

export const identitySlot = (name: string, size: number, declared?: number): number => {
  if (size < 1) { return 1 }
  if (declared !== undefined && Number.isInteger(declared) && declared >= 1) { return ((declared - 1) % size) + 1 }
  return (fnv1a(name) % size) + 1
}

// The activity's own outcome, else its type's; a kind that declares none is ok, whatever it is called (Principle 24).
export const outcomeOf = (activity: { outcome?: Outcome }, declared?: Outcome): Outcome => activity.outcome ?? declared ?? 'ok'

const numberOf = (value: unknown): number | undefined => {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() !== '' ? Number(value) : NaN
  return Number.isFinite(n) ? n : undefined
}

export const magnitudeField = (fields: ReadonlyArray<FieldDescriptor>): FieldDescriptor | undefined => fields.find((field) => meaningOf(field) === 'magnitude')

const SCALES: Record<NonNullable<FieldDescriptor['scale']>, (n: number) => number> = {
  linear: (n) => n,
  sqrt: (n) => Math.sqrt(Math.max(n, 0)),
  log: (n) => Math.log10(Math.max(n, Number.MIN_VALUE)),
}

/**
 * magnitudeOf
 *
 * @description An entity's one measure, normalised to 0..1 by its field's scale and domain. Without a domain the value
 *              is taken as already normalised.
 */

export const magnitudeOf = (attrs: Record<string, unknown> | undefined, field: FieldDescriptor | undefined): number | undefined => {
  if (!field) { return undefined }
  const value = numberOf(attrs?.[field.key])
  if (value === undefined) { return undefined }
  const f = SCALES[field.scale ?? 'linear']
  const [low, high] = field.domain ?? [0, 1]
  const span = f(high) - f(low)
  const t = span === 0 ? 1 : (f(value) - f(low)) / span
  return Math.min(1, Math.max(0, t))
}

const VALID: Partial<Record<Coordinate, (n: number) => boolean>> = {
  latitude: (n) => n >= -90 && n <= 90,
  longitude: (n) => n >= -180 && n <= 180,
}

/**
 * coordinatesOf
 *
 * @description Where an entity is, by coordinate: from its position fields that name one, with latitude and longitude
 *              checked as degrees. A value out of range places nothing.
 */

export const coordinatesOf = (attrs: Record<string, unknown> | undefined, fields: ReadonlyArray<FieldDescriptor>): Partial<Record<Coordinate, number>> => {
  const out: Partial<Record<Coordinate, number>> = {}
  fields.forEach((field) => {
    if (meaningOf(field) !== 'position' || !field.coordinate || out[field.coordinate] !== undefined) { return }
    const value = numberOf(attrs?.[field.key])
    if (value !== undefined && (VALID[field.coordinate]?.(value) ?? true)) { out[field.coordinate] = value }
  })
  return out
}

export interface OccurrenceMeaning {
  salience?: SalienceRule
  direction?: Direction
  pairs?: string
  magnitude?: KindMagnitude
}

/**
 * salienceOf
 *
 * @description How much attention an occurrence asks for: its type's salience, or the step its field's value reaches
 *              (read from the occurrence, else from the entity it happens on). Undeclared, a warning or an error is
 *              notable and the rest routine (sound §4).
 */

export const salienceOf = (outcome: Outcome, declared: SalienceRule | undefined, attrs?: Record<string, unknown>, entity?: Record<string, unknown>): Salience => {
  const fallback: Salience = outcome === 'ok' ? 'routine' : 'notable'
  if (declared === undefined) { return fallback }
  if (typeof declared === 'string') { return declared }
  const value = numberOf(attrs?.[declared.from]) ?? numberOf(entity?.[declared.from])
  if (value === undefined) { return fallback }
  return [...declared.steps].sort((a, b) => a[0] - b[0]).reduce<Salience>((reached, [from, salience]) => value >= from ? salience : reached, 'routine')
}

// An occurrence's own magnitude, else its type's field normalised, else none.
export const occurrenceMagnitude = (activity: { magnitude?: number, attrs?: Record<string, unknown> }, declared: KindMagnitude | undefined, entity?: Record<string, unknown>): number | undefined => {
  if (declared) {
    const field: FieldDescriptor = { key: declared.from, role: 'magnitude', ...(declared.scale ? { scale: declared.scale } : {}), ...(declared.domain ? { domain: declared.domain } : {}) }
    return magnitudeOf(activity.attrs?.[declared.from] !== undefined ? activity.attrs : entity, field)
  }
  return typeof activity.magnitude === 'number' && Number.isFinite(activity.magnitude) ? Math.min(1, Math.max(0, activity.magnitude)) : undefined
}

// The viewer's own occurrence kinds for a change of health; no source declares them.
export const HEALTH_ONSET: string = 'healthWorsened'

export const HEALTH_RECOVERY: string = 'healthRecovered'

export interface Transition {
  kind: string
  outcome: Outcome
  direction: Direction
}

const FAULTS: Partial<Record<Health, Outcome>> = { warning: 'warning', critical: 'error' }

/**
 * transitionOf
 *
 * @description The occurrence a change of health is: worsening into warning or critical is an onset with that
 *              outcome, a return to ok from either is its recovery. Changes into or out of unknown and inactive are a
 *              loss of information, not a fault, and make none; nor does easing from critical to warning.
 */

export const transitionOf = (before: Health | undefined, after: Health | undefined): Transition | undefined => {
  if (!before || !after || before === after) { return undefined }
  const fault = FAULTS[after]
  if (fault && HEALTH_SEVERITY[after] > HEALTH_SEVERITY[before] && before !== 'unknown' && before !== 'inactive') { return { kind: HEALTH_ONSET, outcome: fault, direction: 'onset' } }
  if (after === 'ok' && FAULTS[before]) { return { kind: HEALTH_RECOVERY, outcome: 'ok', direction: 'recovery' } }
  return undefined
}

export interface Carrier {
  type?: string
  attrs?: Record<string, unknown>
  // The fields its type declares.
  fields: ReadonlyArray<FieldDescriptor>
  provenance?: Provenance
}

const present = (value: unknown): boolean => value !== undefined && value !== null && value !== ''

// A health field counts when declared: a missing value is unknown health, which is still health.
const has = (carrier: Carrier, need: Ingredient): boolean => {
  if ('curated' in need) {
    const p = carrier.provenance
    if (need.curated === 'type') { return !!carrier.type }
    if (need.curated === 'sources') { return !!p && p.sources.length > 0 }
    if (need.curated === 'conflicts') { return !!p && p.disputed.length > 0 }
    return !!p?.stub
  }
  const field = carrier.fields.find((candidate) => meaningOf(candidate) === need.role && (need.coordinate === undefined || candidate.coordinate === need.coordinate))
  if (!field) { return false }
  if (need.role === 'health') { return true }
  if (need.coordinate) { return coordinatesOf(carrier.attrs, [field])[need.coordinate] !== undefined }
  return present(carrier.attrs?.[field.key])
}

/**
 * facetsOf
 *
 * @description The facets a carrier has earned, in catalogue order: those whose every ingredient is present and whose
 *              prerequisites it also has (Principle 19).
 */

export const facetsOf = (carrier: Carrier, catalogue: ReadonlyArray<Facet> = FACETS): Facet[] => {
  const earned = new Set<string>()
  return catalogue.filter((entry) => {
    const ok = entry.needs.every((need) => has(carrier, need)) && (entry.after ?? []).every((name) => earned.has(name))
    if (ok) { earned.add(entry.facet) }
    return ok
  })
}

export { COORDINATES }
