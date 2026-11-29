import { describe, expect, it } from 'vitest'
import World, { Contribution } from '../World'

const quake = (key: string, props: Record<string, string | number | boolean>) => ({ type: 'Quake', key, props })

const usgs: Contribution = {
  entities: [quake('q1', { magnitude: 4.8, alert: 'green' }), { type: 'Agency', key: 'NEIC', props: {} }],
  relations: [{ type: 'locatedBy', from: { type: 'Quake', key: 'q1' }, to: { type: 'Agency', key: 'NEIC' } }],
}

const emsc: Contribution = {
  entities: [quake('q1', { magnitude: 5.1, region: 'VANUATU REGION' }), quake('q2', { magnitude: 3.6 }), { type: 'Agency', key: 'NEIC', props: {} }],
  relations: [
    { type: 'locatedBy', from: { type: 'Quake', key: 'q1' }, to: { type: 'Agency', key: 'NEIC' } },
    { type: 'inRegion', from: { type: 'Quake', key: 'q2' }, to: { type: 'Region', key: 'SIMEULUE' } },
  ],
}

const world = (): World => {
  const w = new World({ precedence: ['usgs', 'emsc'], tolerance: { magnitude: 0.2 } })
  w.set('emsc', emsc)
  w.set('usgs', usgs)
  return w
}

describe('World', () => {

  it('merges reports of one entity, the first source in precedence winning, and keeps each source\'s values', () => {
    const q1 = world().entity('Quake:q1')
    expect(q1?.props).toEqual({ magnitude: 4.8, alert: 'green', region: 'VANUATU REGION' })
    expect(q1?.sources).toEqual(['usgs', 'emsc'])
    expect(q1?.bySource.emsc).toEqual({ magnitude: 5.1, region: 'VANUATU REGION' })
  })

  it('chooses a property\'s value by its merge rule: the largest, the smallest, or the latest report', () => {
    const merged = (merge: Record<string, 'max' | 'min' | 'latest' | 'precedence'>, at?: { usgs: number, emsc: number }) => {
      const w = new World({ precedence: ['usgs', 'emsc'], merge })
      w.set('emsc', emsc, at?.emsc)
      w.set('usgs', usgs, at?.usgs)
      return w.entity('Quake:q1')?.props.magnitude
    }
    expect([merged({ magnitude: 'max' }), merged({ magnitude: 'min' }), merged({ magnitude: 'precedence' })]).toEqual([5.1, 4.8, 4.8])
    expect([merged({ magnitude: 'latest' }, { usgs: 1, emsc: 2 }), merged({ magnitude: 'latest' }, { usgs: 3, emsc: 2 }), merged({ magnitude: 'latest' })]).toEqual([5.1, 4.8, 4.8])
  })

  it('reports a conflict only beyond a property\'s tolerance', () => {
    expect(world().entity('Quake:q1')?.conflicts).toEqual([{ property: 'magnitude', values: { emsc: 5.1, usgs: 4.8 } }])
    const close = world()
    close.set('emsc', { ...emsc, entities: [quake('q1', { magnitude: 4.9 })] })
    expect(close.entity('Quake:q1')?.conflicts).toEqual([])
  })

  it('keeps one relation per type and ends, attributed to every source that states it', () => {
    const relations = world().relations()
    expect(relations.find((r) => r.type === 'locatedBy')?.sources).toEqual(['usgs', 'emsc'])
    expect(relations).toHaveLength(2)
  })

  it('makes a stub of an entity a relation names but no source asserts', () => {
    expect(world().entity('Region:SIMEULUE')).toMatchObject({ stub: true, sources: [] })
  })

  it('retracts exactly what a source contributed', () => {
    const w = world()
    expect(w.retract('emsc')).toBe(true)
    expect(w.entity('Quake:q2')).toBeUndefined()
    expect(w.entity('Region:SIMEULUE')).toBeUndefined()
    expect(w.entity('Quake:q1')?.props).toEqual({ magnitude: 4.8, alert: 'green' })
    expect(w.relations().map((r) => r.sources)).toEqual([['usgs']])
    expect(w.retract('emsc')).toBe(false)
  })

  it('replaces a source\'s last contribution with its next', () => {
    const w = world()
    w.set('emsc', { entities: [], relations: [] })
    expect(w.entities('Quake').map((e) => e.id)).toEqual(['Quake:q1'])
  })

  it('keeps an entity\'s id when a resolver matches its key to another source\'s, and reports the merge', () => {
    const w = new World({ precedence: ['usgs', 'emsc'] })
    w.set('emsc', { entities: [quake('emsc:9', { magnitude: 5.1 })], relations: [] })
    expect(w.entities().map((e) => e.id)).toEqual(['Quake:emsc:9'])
    w.set('usgs', { entities: [quake('usgs:1', { magnitude: 4.8 })], relations: [{ type: 'locatedBy', from: { type: 'Quake', key: 'usgs:1' }, to: { type: 'Agency', key: 'NEIC' } }] })
    expect(w.entities('Quake').map((e) => e.id)).toEqual(['Quake:emsc:9', 'Quake:usgs:1'])
    w.identify('Quake', [['usgs:1', 'emsc:9']])
    expect(w.entities('Quake').map((e) => [e.id, e.aliases.sort(), e.props.magnitude])).toEqual([['Quake:emsc:9', ['emsc:9', 'usgs:1'], 4.8]])
    expect(w.relations().map((r) => r.from)).toEqual(['Quake:emsc:9'])
    expect(w.takeEvents()).toEqual([{ type: 'merged', entityType: 'Quake', from: 'Quake:usgs:1', into: 'Quake:emsc:9' }])
    expect(w.takeEvents()).toEqual([])
  })

  it('reports a split when a match is withdrawn', () => {
    const w = new World({ precedence: ['usgs', 'emsc'] })
    w.set('usgs', { entities: [quake('usgs:1', {})], relations: [] })
    w.set('emsc', { entities: [quake('emsc:9', {})], relations: [] })
    w.identify('Quake', [['usgs:1', 'emsc:9']])
    expect(w.entities().map((e) => e.id)).toEqual(['Quake:usgs:1'])
    w.identify('Quake', [])
    expect(w.entities().map((e) => e.id).sort()).toEqual(['Quake:emsc:9', 'Quake:usgs:1'])
    expect(w.takeEvents()).toEqual([{ type: 'split', entityType: 'Quake', from: 'Quake:usgs:1', into: 'Quake:emsc:9' }])
  })
})
