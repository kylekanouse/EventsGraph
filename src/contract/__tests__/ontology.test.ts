import { describe, expect, it } from 'vitest'
import { OntologySchema, retained } from '..'

const valid = {
  version: '2.0.0',
  entities: [{
    type: 'Quake', key: ['id'],
    properties: [
      { key: 'magnitude', type: 'number', merge: 'max', tolerance: 0.2 },
      { key: 'lens', values: { both: 'Both agencies' } },
      { key: 'region', role: 'group' },
      { key: 'lat', role: 'position' },
    ],
    layer: { label: 'Seismic events', hidden: false },
    encoding: { color: '#e3b341', size: { from: 'attrs.magnitude', range: [2, 12] } },
  }],
  relations: [{ type: 'inRegion', from: 'Quake', to: 'Region', display: 'never', encoding: { color: '#30363d' } }],
  occurrences: [{ type: 'QuakeDetected', on: 'Quake', retain: { count: 100, ageSec: 86400 } }],
  intents: [
    { intent: 'nearby', on: 'Quake', label: 'Quakes nearby', effect: 'read', scope: 'viewer', result: 'facts', decomposition: 'all' },
    { intent: 'acknowledge', on: 'Quake', label: 'Acknowledge', effect: 'write', confirm: 'Marks the quake as seen for everyone' },
  ],
}

describe('the full ontology', () => {

  it('takes merge rules, value labels, roles, type looks, relation display, retention and intents', () => {
    expect(OntologySchema.safeParse(valid).success).toBe(true)
  })

  it('refuses a type look that matches, a write intent without confirm, an intent twice, and an unknown merge rule', () => {
    const bad = [
      { ...valid, entities: [{ ...valid.entities[0], encoding: { match: { kind: 'Quake' }, color: '#fff' } }] },
      { ...valid, intents: [{ intent: 'wipe', on: 'Quake', label: 'Wipe', effect: 'write' }] },
      { ...valid, intents: [valid.intents[0], valid.intents[0]] },
      { ...valid, entities: [{ ...valid.entities[0], properties: [{ key: 'magnitude', merge: 'mean' }] }] },
      { ...valid, occurrences: [{ type: 'QuakeDetected', retain: { count: 0 } }] },
    ]
    bad.forEach((ontology, i) => expect(OntologySchema.safeParse(ontology).success, String(i)).toBe(false))
  })
})

describe('retained', () => {

  const ontology = OntologySchema.parse(valid)
  const at = (kind: string, secondsAgo: number) => ({ kind, at: 1_000_000 - secondsAgo * 1000 })
  const read = (item: { kind: string, at: number }) => item

  it('keeps the newest of a type up to its count, and none older than its age', () => {
    const items = [at('QuakeDetected', 90000), ...Array.from({ length: 120 }, (_v, i) => at('QuakeDetected', 120 - i)), at('Other', 99999)]
    const kept = retained(items, ontology, 1_000_000, read)
    expect(kept.filter((item) => item.kind === 'QuakeDetected')).toHaveLength(100)
    expect(kept[0]).toEqual(items[21])
    expect(kept.at(-1)).toEqual(at('Other', 99999))
  })

  it('keeps everything without a rule, and what it cannot place', () => {
    expect(retained([at('A', 1)], undefined, 0, read)).toHaveLength(1)
    expect(retained([{ kind: 'QuakeDetected', at: 0 }], ontology, 1e12, () => undefined)).toHaveLength(1)
  })
})
