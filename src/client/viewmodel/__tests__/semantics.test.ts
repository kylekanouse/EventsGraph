import { describe, it, expect } from 'vitest'
import { ManifestContext } from '../../../contract'
import Semantics from '../Semantics'
import { legendFromEncoding } from '../legend'
import { effectiveOntology } from '../../../compose/ontology'
import { context as v2Context } from './fixtures'

const declared: ManifestContext = {
  ...v2Context,
  fields: {
    node: [
      'owner',
      { key: 'weight', label: 'Weight', type: 'number', role: 'primary' },
      { key: 'status', label: 'Status', role: 'health', health: { ok: 'ok', degraded: 'warning', down: 'critical' } },
      { key: 'secret', role: 'hidden' },
    ],
    activity: [{ key: 'latencyMs', label: 'Latency', unit: 'ms', type: 'number', role: 'primary' }],
  },
  kinds: {
    node: [{ kind: 'service', label: 'Service', plural: 'Services' }],
    link: [{ kind: 'calls', label: 'calls', inverseLabel: 'called by' }],
    activity: [{ kind: 'fault', outcome: 'error' }],
  },
}

describe('Semantics (declared)', () => {

  it('orders by role, labels with units, and marks declared meaning', () => {
    const fields = new Semantics(declared).fields('node', { status: 'down', weight: 4, owner: 'team-1', extra: 1 })
    expect(fields.map((f) => [f.key, f.role, f.basis])).toEqual([
      ['status', 'health', 'declared'], ['weight', 'primary', 'declared'], ['owner', 'detail', 'inferred'],
      ['extra', 'detail', 'inferred'], ['secret', 'hidden', 'declared'],
    ])
    const latency = new Semantics(declared).fields('activity', { latencyMs: 143.256 })[0]
    expect([latency.label, latency.unit, latency.display]).toEqual(['Latency', 'ms', '143'])
  })

  it('derives health only when declared, and reads relations, kinds and outcomes from declarations', () => {
    const semantics = new Semantics(declared)
    expect(semantics.healthOf({ attrs: { status: 'degraded' } })).toBe('warning')
    expect(new Semantics(v2Context).healthOf({ attrs: { status: 'degraded' } })).toBeUndefined()
    expect(semantics.relationPhrase('calls', 'in')).toBe('called by')
    expect(semantics.relationPhrase('calls', 'out')).toBe('calls')
    expect(semantics.relationPhrase('reads', 'out')).toBe('→ reads')
    expect(semantics.kindLabel('service', true)).toBe('Services')
    expect(semantics.outcomeOf({ kind: 'fault' })).toBe('error')
    expect(semantics.outcomeOf({ kind: 'request', outcome: 'warning' })).toBe('warning')
    expect(semantics.outcomeOf({ kind: 'error' })).toBe('error')
  })

  it('explains health and the error glyph in the legend', () => {
    const sections = legendFromEncoding(declared.encoding, [], () => undefined, { critical: 1, warning: 2 }, true)
    expect(sections.find((s) => s.title === 'Health')?.rows.map((r) => [r.label, r.ring, r.count])).toEqual([
      ['Critical', 'double', 1], ['Warning', 'single', 2], ['Unknown', 'dashed', 0],
    ])
    expect(sections.find((s) => s.title === 'Activity')?.rows.at(-1)).toMatchObject({ label: 'Error', shape: 'diamond' })
  })
})

describe('Semantics (ontology)', () => {

  const other: ManifestContext = { ...v2Context, id: 'other', kinds: { node: [{ kind: 'service', label: 'Microservice' }] } }

  it('gives two contexts that declare the same type one legend row, labelled by the effective ontology', () => {
    const ontology = effectiveOntology([
      { contractVersion: '3', oracle: { id: 'a', label: 'A' }, contexts: [declared] },
      { contractVersion: '3', oracle: { id: 'b', label: 'B' }, contexts: [other] },
    ])
    const rows = [declared, other].map((context) => {
      const meaning = new Semantics(context, context.encoding, ontology)
      return legendFromEncoding(meaning.profile, [{ id: 'x', kind: 'service' }]).find((s) => s.title === 'Kinds')?.rows.map((r) => meaning.kindLabel(r.kind, true))
    })
    expect(rows).toEqual([['Services'], ['Services']])
  })

  it('reads a type\'s properties, health and labels before the context\'s own', () => {
    const ontology = {
      version: '1.0.0',
      entities: [{ type: 'service', key: ['id'], label: 'Workload', properties: [{ key: 'weight', label: 'Load', unit: '%' }, { key: 'state', role: 'health' as const, health: { bad: 'critical' as const } }] }],
      relations: [{ type: 'calls', label: 'invokes' }],
      occurrences: [{ type: 'fault', label: 'Fault', outcome: 'warning' as const }],
    }
    const meaning = new Semantics(declared, declared.encoding, ontology)
    expect(meaning.kindLabel('service', true)).toBe('Workloads')
    expect(meaning.fields('node', { weight: 4, owner: 'x' }, 'service').find((f) => f.key === 'weight')).toMatchObject({ label: 'Load', unit: '%' })
    expect(meaning.fields('node', { weight: 4 }).find((f) => f.key === 'weight')?.label).toBe('Weight')
    expect(meaning.healthOf({ kind: 'service', attrs: { state: 'bad' } })).toBe('critical')
    expect(meaning.relationPhrase('calls', 'out')).toBe('invokes')
    expect([meaning.activityLabel('fault'), meaning.outcomeOf({ kind: 'fault' })]).toEqual(['Fault', 'warning'])
  })
})

describe('Semantics (value labels)', () => {

  it('reads a value\'s label from its type, or any type naming the property, in fields and on request', () => {
    const ontology = { version: '1.0.0', entities: [{ type: 'service', key: ['id'], properties: [{ key: 'tier', values: { t1: 'Tier one' } }] }] }
    const meaning = new Semantics(declared, declared.encoding, ontology)
    expect(meaning.fields('node', { tier: 't1' }, 'service').find((f) => f.key === 'tier')?.display).toBe('Tier one')
    expect([meaning.valueLabel('tier', 't1'), meaning.valueLabel('tier', 't2', 'service'), meaning.valueLabel('other', 't1')]).toEqual(['Tier one', undefined, undefined])
    const rows = legendFromEncoding({ nodes: [{ match: { kind: 'service' }, color: { from: 'attrs.tier', map: { t1: '#fff', t2: '#000' } } }] }, [], () => undefined, undefined, false, (key, value, kind) => meaning.valueLabel(key, value, kind))
    expect(rows.find((s) => s.title === 'Node colour')?.rows.map((r) => r.label)).toEqual(['Tier one', 'tier: t2'])
  })
})
