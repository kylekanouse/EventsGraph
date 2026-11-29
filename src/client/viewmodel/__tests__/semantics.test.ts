import { describe, it, expect } from 'vitest'
import { ManifestContext } from '../../../contract'
import Semantics from '../Semantics'
import { legendFromEncoding } from '../legend'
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

  it('lists the node kinds the source says start hidden', () => {
    expect(new Semantics({ ...declared, kinds: { node: [{ kind: 'service' }, { kind: 'feed', hidden: true }] } }).initiallyHidden).toEqual(['feed'])
    expect(new Semantics(undefined).initiallyHidden).toEqual([])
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
