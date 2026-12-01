import { describe, expect, it } from 'vitest'
import { Manifest } from '../../contract'
import { effectiveOntology, implicitOntology, mergeRulesOf } from '../ontology'

const manifest = (id: string, context: Manifest['contexts'][number]): Manifest => ({ contractVersion: '3', oracle: { id, label: id }, contexts: [context] })

const first = manifest('first', {
  id: 'live', label: 'Live', streamable: true, params: { type: 'object', properties: {} },
  fields: { node: [{ key: 'magnitude', label: 'Magnitude', type: 'number' }], activity: [{ key: 'latencyMs', unit: 'ms' }] },
  kinds: { node: [{ kind: 'Quake', label: 'Earthquake', plural: 'Earthquakes' }], link: [{ kind: 'inRegion', label: 'in', inverseLabel: 'contains' }], activity: [{ kind: 'error', outcome: 'error' }] },
  encoding: { nodes: [{ match: { kind: 'Region' }, color: '#888888' }], activities: [{ match: { kind: 'request' }, pulse: { color: '#58a6ff' } }] },
})

const second = manifest('second', {
  id: 'feed', label: 'Feed', streamable: true, params: { type: 'object', properties: {} },
  fields: { node: [{ key: 'depthKm', unit: 'km' }, { key: 'magnitude', label: 'Size' }] },
  kinds: { node: [{ kind: 'Quake', label: 'Tremor' }] },
})

describe('implicitOntology', () => {

  it('makes each kind a context names a type: declared kinds first, then those its encoding and actions match', () => {
    const ontology = implicitOntology(first.contexts[0])
    expect(ontology.entities?.map((e) => [e.type, e.label, e.key, e.properties?.map((p) => p.key)])).toEqual([
      ['Quake', 'Earthquake', ['id'], ['magnitude']],
      ['Region', undefined, ['id'], ['magnitude']],
    ])
    expect(ontology.relations).toEqual([{ type: 'inRegion', label: 'in', inverseLabel: 'contains' }])
    expect(ontology.occurrences?.map((o) => [o.type, o.outcome, o.properties?.length])).toEqual([['error', 'error', 1], ['request', undefined, 1]])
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

describe('type looks and defaults', () => {

  const styled = manifest('styled', {
    id: 'live', label: 'Live', streamable: true, params: { type: 'object', properties: {} },
    kinds: { node: [{ kind: 'Quake' }] },
    encoding: { nodes: [{ match: { kind: 'Quake' }, color: '#e3b341' }, { match: { kind: 'Quake' }, size: 6 }, { match: { kind: 'Quake', 'attrs.big': true }, size: 12 }], links: [{ match: { kind: 'inRegion' }, color: '#30363d' }] },
  })

  it('takes a type\'s look from the rules that match its kind alone, later rules winning', () => {
    const ontology = implicitOntology(styled.contexts[0])
    expect(ontology.entities?.[0].encoding).toEqual({ color: '#e3b341', size: 6 })
    expect(ontology.relations?.[0].encoding).toEqual({ color: '#30363d' })
  })

  it('gives every context the first context\'s look, and lets the operator patch it channel by channel and add intents', () => {
    const plain = manifest('plain', { id: 'feed', label: 'Feed', streamable: true, params: { type: 'object', properties: {} }, kinds: { node: [{ kind: 'Quake' }] }, encoding: { nodes: [{ match: { kind: 'Quake' }, color: '#ffffff' }] } })
    expect(effectiveOntology([styled, plain]).entities?.find((e) => e.type === 'Quake')?.encoding).toEqual({ color: '#e3b341', size: 6 })
    const patched = effectiveOntology([styled, plain], { version: '1.0.0', entities: [{ type: 'Quake', key: ['id'], encoding: { size: 9 }, layer: { hidden: true } }], intents: [{ intent: 'nearby', on: 'Quake', label: 'Nearby', effect: 'read' }] })
    const quake = patched.entities?.find((e) => e.type === 'Quake')
    expect([quake?.encoding, quake?.layer, patched.intents?.map((i) => i.intent)]).toEqual([{ color: '#e3b341', size: 9 }, { hidden: true }, ['nearby']])
  })

  it('turns properties\' merge rules and tolerances into the World\'s rules', () => {
    expect(mergeRulesOf([{ type: 'Quake', key: ['id'], properties: [{ key: 'magnitude', tolerance: 0.2, merge: 'max' }, { key: 'depthKm', tolerance: 15 }] }], ['usgs', 'emsc']))
      .toEqual({ precedence: ['usgs', 'emsc'], tolerance: { magnitude: 0.2, depthKm: 15 }, merge: { magnitude: 'max' } })
    expect(mergeRulesOf([], ['a'])).toEqual({ precedence: ['a'] })
  })
})
