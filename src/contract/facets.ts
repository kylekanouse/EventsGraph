import type { Coordinate, Health, MeaningRole } from './semantics'

// Where on a carrier a facet is drawn, and how facets sharing a place combine (form §4).
export const SLOTS = ['coreFill', 'coreOutline', 'bodySize', 'innerRing', 'band', 'halo', 'position', 'enclosure'] as const

export const OPERATORS = ['exclusive', 'dominance', 'juxtaposition', 'superposition'] as const

export type Slot = typeof SLOTS[number]

export type Operator = typeof OPERATORS[number]

export const SLOT_OPERATOR: Record<Slot, Operator> = {
  coreFill: 'exclusive',
  coreOutline: 'exclusive',
  bodySize: 'exclusive',
  innerRing: 'dominance',
  band: 'juxtaposition',
  halo: 'exclusive',
  position: 'exclusive',
  enclosure: 'exclusive',
}

// Slots whose marks are nominal: they say which, not how much, so they never superpose (Principle 21).
export const NOMINAL_SLOTS: ReadonlySet<Slot> = new Set(['coreFill', 'band', 'enclosure'])

// What curation knows of a merged entity that no source field says.
export const CURATED = ['type', 'sources', 'conflicts', 'stub'] as const

export type Curated = typeof CURATED[number]

export type Ingredient = { role: MeaningRole, coordinate?: Coordinate } | { curated: Curated }

export interface Facet {
  facet: string
  label: string
  needs: Ingredient[]
  after?: string[]
  yields?: { scale: 'health', value: Health }
  slot: Slot
}

/**
 * FACETS
 *
 * @description The closed catalogue of what a carrier can show beyond its identity, in band order. A carrier has a
 *              facet when every ingredient is present; no source names one. A facet enters only when two unrelated
 *              domains would earn it.
 */

export const FACETS: ReadonlyArray<Facet> = [
  { facet: 'Typed', label: 'Type', needs: [{ curated: 'type' }], slot: 'coreFill' },
  { facet: 'Healthy', label: 'Health', needs: [{ role: 'health' }], slot: 'innerRing' },
  { facet: 'Measured', label: 'Size', needs: [{ role: 'magnitude' }], slot: 'bodySize' },
  { facet: 'Located', label: 'Place', needs: [{ role: 'position', coordinate: 'latitude' }, { role: 'position', coordinate: 'longitude' }], slot: 'position' },
  { facet: 'Grouped', label: 'Group', needs: [{ role: 'group' }], slot: 'enclosure' },
  { facet: 'Attributed', label: 'Reported by', needs: [{ curated: 'sources' }], slot: 'band' },
  { facet: 'Disputed', label: 'Disputed', needs: [{ curated: 'conflicts' }], after: ['Attributed'], slot: 'band' },
  { facet: 'Provisional', label: 'Known only by reference', needs: [{ curated: 'stub' }], slot: 'coreOutline' },
]

export const facet = (name: string): Facet | undefined => FACETS.find((entry) => entry.facet === name)

// Positions the band offers; facets away from normal take them first (form §6). Provisional, until tested with people.
export const BAND_POSITIONS: number = 4
