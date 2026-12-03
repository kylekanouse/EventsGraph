import { describe, it, expect } from 'vitest'
import { HEALTH_ONSET, HEALTH_RECOVERY, coordinatesOf, identitySlot, magnitudeField, magnitudeOf, occurrenceMagnitude, outcomeOf, salienceOf, transitionOf } from '../meaning'
import { ActivityKindSchema, FieldDescriptorSchema } from '../semantics'
import { pairProblems } from '../ontology'
import { FEED_SOURCE, provenanceField, provenanceOf } from '../provenance'

describe('identitySlot', () => {

  it('is a function of the name alone, inside the palette', () => {
    const names = ['Supplier', 'Plant', 'Hub', 'DC', 'Store', 'Quake', 'Region', 'Agency']
    const slots = names.map((name) => identitySlot(name, 8))
    expect(slots.every((slot) => slot >= 1 && slot <= 8)).toBe(true)
    expect(names.map((name) => identitySlot(name, 8))).toEqual(slots)
    expect(identitySlot('Supplier', 8)).toBe(identitySlot('Supplier', 8))
  })

  it('wraps a declared slot past the palette: 9 draws as 1', () => {
    expect(identitySlot('Any', 8, 9)).toBe(1)
    expect(identitySlot('Any', 8, 16)).toBe(8)
    expect(identitySlot('Any', 8, 64)).toBe(8)
  })

  it('takes a declared slot, wrapped into the palette', () => {
    expect(identitySlot('Anything', 8, 3)).toBe(3)
    expect(identitySlot('Anything', 8, 10)).toBe(2)
    expect(identitySlot('Anything', 8, 0)).toBe(identitySlot('Anything', 8))
  })
})

describe('outcomeOf', () => {

  it('never reads an outcome from a kind\'s name', () => {
    expect(outcomeOf({})).toBe('ok')
    expect(outcomeOf({}, 'error')).toBe('error')
    expect(outcomeOf({ outcome: 'warning' }, 'error')).toBe('warning')
  })
})

describe('magnitudeOf', () => {

  const field = FieldDescriptorSchema.parse({ key: 'throughput', role: 'magnitude', scale: 'log', domain: [10, 1000] })

  it('normalises by scale and domain, clamped to 0..1', () => {
    expect(magnitudeOf({ throughput: 100 }, field)).toBeCloseTo(0.5)
    expect(magnitudeOf({ throughput: 5000 }, field)).toBe(1)
    expect(magnitudeOf({ throughput: 1 }, field)).toBe(0)
    expect(magnitudeOf({ throughput: '100' }, field)).toBeCloseTo(0.5)
    expect(magnitudeOf({}, field)).toBeUndefined()
    expect(magnitudeOf({ throughput: 1 }, undefined)).toBeUndefined()
  })

  it('inverts for a domain given high to low: the low end draws largest', () => {
    const reversed = FieldDescriptorSchema.parse({ key: 'depth', role: 'magnitude', domain: [700, 0] })
    expect(magnitudeOf({ depth: 0 }, reversed)).toBe(1)
    expect(magnitudeOf({ depth: 700 }, reversed)).toBe(0)
    expect(magnitudeOf({ depth: 175 }, reversed)).toBeCloseTo(0.75)
    expect(magnitudeOf({ depth: 900 }, reversed)).toBe(0)
  })

  it('finds a type\'s magnitude among its fields', () => {
    expect(magnitudeField([{ key: 'a', role: 'primary' }, field])?.key).toBe('throughput')
  })
})

describe('coordinatesOf', () => {

  const fields = [
    FieldDescriptorSchema.parse({ key: 'lat', role: 'position', coordinate: 'latitude' }),
    FieldDescriptorSchema.parse({ key: 'lon', role: 'position', coordinate: 'longitude' }),
    FieldDescriptorSchema.parse({ key: 'tier', role: 'position' }),
  ]

  it('reads coordinates by role, never by field name', () => {
    expect(coordinatesOf({ lat: 52.5, lon: 13.4, tier: 2 }, fields)).toEqual({ latitude: 52.5, longitude: 13.4 })
    expect(coordinatesOf({ lat: 152, lon: '13.4' }, fields)).toEqual({ longitude: 13.4 })
  })

  it('refuses meaning keys that their role does not carry', () => {
    expect(FieldDescriptorSchema.safeParse({ key: 'lat', coordinate: 'latitude' }).success).toBe(false)
    expect(FieldDescriptorSchema.safeParse({ key: 'x', role: 'primary', domain: [0, 1] }).success).toBe(false)
  })
})

describe('occurrence meaning', () => {
  it('reads salience from the type, or from a field by thresholds, defaulting by outcome', () => {
    const steps = { from: 'magnitude', steps: [[4.5, 'notable'], [6, 'major']] as Array<[number, 'notable' | 'major']> }
    expect([salienceOf('ok', undefined), salienceOf('warning', undefined), salienceOf('error', undefined)]).toEqual(['routine', 'notable', 'notable'])
    expect(salienceOf('ok', 'major')).toBe('major')
    expect([3, 4.5, 5.9, 6.2].map((magnitude) => salienceOf('ok', steps, undefined, { magnitude }))).toEqual(['routine', 'notable', 'notable', 'major'])
    expect(salienceOf('ok', steps, { magnitude: 7 }, { magnitude: 3 })).toBe('major')
    expect(salienceOf('error', steps)).toBe('notable')
  })

  it('normalises an occurrence\'s magnitude from its own field, else its entity\'s, else its own number', () => {
    const declared = { from: 'magnitude', domain: [2, 8] as [number, number] }
    expect(occurrenceMagnitude({ attrs: { magnitude: 5 } }, declared)).toBe(0.5)
    expect(occurrenceMagnitude({}, declared, { magnitude: 8 })).toBe(1)
    expect(occurrenceMagnitude({ magnitude: 3 }, undefined)).toBe(1)
    expect(occurrenceMagnitude({}, undefined)).toBeUndefined()
  })

  it('makes a change of health an onset or a recovery, and nothing else an occurrence', () => {
    expect(transitionOf('ok', 'warning')).toEqual({ kind: HEALTH_ONSET, outcome: 'warning', direction: 'onset' })
    expect(transitionOf('warning', 'critical')).toEqual({ kind: HEALTH_ONSET, outcome: 'error', direction: 'onset' })
    expect(transitionOf('critical', 'ok')).toEqual({ kind: HEALTH_RECOVERY, outcome: 'ok', direction: 'recovery' })
    expect([transitionOf('critical', 'warning'), transitionOf('ok', 'unknown'), transitionOf('unknown', 'critical'), transitionOf('ok', 'inactive'), transitionOf('inactive', 'ok'), transitionOf(undefined, 'critical'), transitionOf('ok', 'ok')]).toEqual(Array(7).fill(undefined))
  })

  it('pairs only an onset with a recovery that exists', () => {
    expect(pairProblems([{ type: 'Closed', direction: 'onset', pairs: 'Opened' }, { type: 'Opened', direction: 'recovery', pairs: 'Closed' }])).toEqual([])
    expect(pairProblems([{ type: 'Closed', direction: 'onset', pairs: 'Gone' }]).map((p) => p.index)).toEqual([0])
    expect(pairProblems([{ type: 'Closed', direction: 'onset', pairs: 'Shut' }, { type: 'Shut', direction: 'onset' }]).map((p) => p.index)).toEqual([0])
    expect(ActivityKindSchema.safeParse({ kind: 'X', salience: { from: 'm', steps: [] } }).success).toBe(false)
  })
})

describe('provenance', () => {
  it('reads the node field, and a node without one is reported by the feed alone', () => {
    expect(provenanceOf({ provenance: { sources: ['usgs', 'My, file'], partial: true, disputed: ['magnitude'] } })).toEqual({ sources: ['usgs', 'My, file'], partial: true, disputed: ['magnitude'], stub: false })
    expect(provenanceOf({}, 'quakes')).toEqual({ sources: ['quakes'], partial: false, disputed: [], stub: false })
    expect(provenanceOf({ provenance: { sources: [FEED_SOURCE, 'Mine'] } }, 'routing').sources).toEqual(['routing', 'Mine'])
    expect(provenanceField({ sources: ['a'], partial: false, disputed: [], stub: true })).toEqual({ sources: ['a'], stub: true })
  })
})
