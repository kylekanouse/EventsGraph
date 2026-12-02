import { describe, expect, it } from 'vitest'
import { Manifest } from '../../contract'
import { effectiveOntology, implicitOntology, mergeRulesOf } from '../ontology'

const manifest = (id: string, context: Manifest['contexts'][number]): Manifest => ({ contractVersion: '3', oracle: { id, label: id }, contexts: [context] })

const first = manifest('first', {
  id: 'live', label: 'Live', streamable: true, params: { type: 'object', properties: {} },
  fields: { node: [{ key: 'magnitude', label: 'Magnitude', type: 'number' }], activity: [{ key: 'latencyMs', unit: 'ms' }] },
  kinds: { node: [{ kind: 'Quake', label: 'Earthquake', plural: 'Earthquakes' }], link: [{ kind: 'inRegion', label: 'in', inverseLabel: 'contains' }], activity: [{ kind: 'error', outcome: 'error' }] },
  intents: [{ intent: 'describe', label: 'Details', on: 'Region', effect: 'read', result: 'details' }],
})

const second = manifest('second', {
  id: 'feed', label: 'Feed', streamable: true, params: { type: 'object', properties: {} },
  fields: { node: [{ key: 'depthKm', unit: 'km' }, { key: 'magnitude', label: 'Size' }] },
  kinds: { node: [{ kind: 'Quake', label: 'Tremor' }] },
})

describe('implicitOntology', () => {

  it('makes each kind a context names a type: declared kinds first, then those its intents name', () => {
    const ontology = implicitOntology(first.contexts[0])
    expect(ontology.entities?.map((e) => [e.type, e.label, e.key, e.properties?.map((p) => p.key)])).toEqual([
      ['Quake', 'Earthquake', ['id'], ['magnitude']],
      ['Region', undefined, ['id'], ['magnitude']],
    ])
    expect(ontology.relations).toEqual([{ type: 'inRegion', label: 'in', inverseLabel: 'contains' }])
    expect(ontology.occurrences?.map((o) => [o.type, o.outcome, o.properties?.length])).toEqual([['error', 'error', 1]])
    expect(ontology.intents).toEqual([{ intent: 'describe', label: 'Details', on: 'Region', effect: 'read', result: 'details' }])
  })

  it('carries an activity kind\'s retention onto its occurrence type', () => {
    const ontology = implicitOntology({ ...first.contexts[0], kinds: { activity: [{ kind: 'request', retain: { count: 60 } }, { kind: 'error', outcome: 'error' }] } })
    expect(ontology.occurrences?.map((o) => [o.type, o.retain])).toEqual([['request', { count: 60 }], ['error', undefined]])
  })

  it('is empty for a context that names no kinds', () => {
    expect(implicitOntology({ id: 'x', label: 'X', streamable: false, params: { type: 'object', properties: {} } })).toMatchObject({ entities: [], relations: [], occurrences: [] })
  })
})

describe('effectiveOntology', () => {

  it('gives a type two contexts declare one entry: the first label, and properties merged by key', () => {
    const quake = effectiveOntology([first, second]).entities?.find((e) => e.type === 'Quake')
    expect([quake?.label, quake?.plural]).toEqual(['Earthquake', 'Earthquakes'])
    expect(quake?.properties).toEqual([{ key: 'magnitude', label: 'Magnitude', type: 'number' }, { key: 'depthKm', unit: 'km' }])
    expect(effectiveOntology([second, first]).entities?.find((e) => e.type === 'Quake')?.label).toBe('Tremor')
  })

  it('lets the operator\'s ontology patch a type field by field, add types, and set the version', () => {
    const ontology = effectiveOntology([first, second], {
      version: '2.1.0',
      entities: [{ type: 'Quake', key: ['eventKey'], label: 'Seismic event', properties: [{ key: 'magnitude', role: 'primary' }] }, { type: 'Station', key: ['code'] }],
    })
    const quake = ontology.entities?.find((e) => e.type === 'Quake')
    expect(ontology.version).toBe('2.1.0')
    expect([quake?.label, quake?.plural, quake?.key]).toEqual(['Seismic event', 'Earthquakes', ['eventKey']])
    expect(quake?.properties?.[0]).toEqual({ key: 'magnitude', label: 'Magnitude', type: 'number', role: 'primary' })
    expect(ontology.entities?.map((e) => e.type)).toEqual(['Quake', 'Region', 'Station'])
  })
})

describe('layout and defaults', () => {

  it('takes the operator\'s layout, layer defaults and intents for a type every context shares', () => {
    const plain = manifest('plain', { id: 'feed', label: 'Feed', streamable: true, params: { type: 'object', properties: {} }, kinds: { node: [{ kind: 'Quake' }], link: [{ kind: 'inRegion' }] } })
    const patched = effectiveOntology([plain], { version: '1.0.0', entities: [{ type: 'Quake', key: ['id'], layout: { charge: -90 }, layer: { hidden: true } }], relations: [{ type: 'inRegion', layout: { distance: 20 } }], intents: [{ intent: 'nearby', on: 'Quake', label: 'Nearby', effect: 'read' }] })
    const quake = patched.entities?.find((e) => e.type === 'Quake')
    expect([quake?.layout, quake?.layer, patched.relations?.[0].layout, patched.intents?.map((i) => i.intent)]).toEqual([{ charge: -90 }, { hidden: true }, { distance: 20 }, ['nearby']])
  })

  it('turns properties\' merge rules and tolerances into the World\'s rules', () => {
    expect(mergeRulesOf([{ type: 'Quake', key: ['id'], properties: [{ key: 'magnitude', tolerance: 0.2, merge: 'max' }, { key: 'depthKm', tolerance: 15 }] }], ['usgs', 'emsc']))
      .toEqual({ precedence: ['usgs', 'emsc'], tolerance: { magnitude: 0.2, depthKm: 15 }, merge: { magnitude: 'max' } })
    expect(mergeRulesOf([], ['a'])).toEqual({ precedence: ['a'] })
  })
})
