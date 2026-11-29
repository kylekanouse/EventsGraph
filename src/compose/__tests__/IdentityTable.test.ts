import { describe, expect, it } from 'vitest'
import IdentityTable, { deliverable } from '../IdentityTable'

const ids = (table: IdentityTable, groups: string[][]) => {
  const { idOf, events } = table.assign('Quake', groups)
  return { keys: Object.fromEntries(idOf), events: events.map((e) => `${e.type} ${e.from}->${e.into}`) }
}

describe('IdentityTable', () => {

  it('keys a new entity by its group\'s first key, and a lone key by itself', () => {
    expect(ids(new IdentityTable(), [['usgs:1', 'emsc:9'], ['emsc:8']])).toEqual({ keys: { 'usgs:1': 'usgs:1', 'emsc:9': 'usgs:1', 'emsc:8': 'emsc:8' }, events: [] })
  })

  it('keeps the older key when two entities are matched', () => {
    const table = new IdentityTable()
    ids(table, [['emsc:9']])
    ids(table, [['usgs:1'], ['emsc:9']])
    expect(ids(table, [['usgs:1', 'emsc:9']])).toEqual({ keys: { 'usgs:1': 'emsc:9', 'emsc:9': 'emsc:9' }, events: ['merged usgs:1->emsc:9'] })
  })

  it('keeps an entity\'s key while one of its sources is retracted, and after it returns', () => {
    const table = new IdentityTable()
    ids(table, [['usgs:1', 'emsc:9']])
    expect(ids(table, [['emsc:9']])).toEqual({ keys: { 'emsc:9': 'usgs:1' }, events: [] })
    expect(ids(table, [['usgs:1', 'emsc:9']])).toEqual({ keys: { 'usgs:1': 'usgs:1', 'emsc:9': 'usgs:1' }, events: [] })
  })

  it('gives the key to the part holding its origin when a match breaks, and a key of its own to the rest', () => {
    const table = new IdentityTable()
    ids(table, [['usgs:1', 'emsc:9']])
    expect(ids(table, [['emsc:9'], ['usgs:1']])).toEqual({ keys: { 'emsc:9': 'emsc:9', 'usgs:1': 'usgs:1' }, events: ['split usgs:1->emsc:9'] })
  })

  it('gives back the key an entity had before it was merged away', () => {
    const table = new IdentityTable()
    ids(table, [['usgs:1'], ['emsc:9']])
    ids(table, [['usgs:1', 'emsc:9']])
    expect(ids(table, [['usgs:1'], ['emsc:9']]).keys).toEqual({ 'usgs:1': 'usgs:1', 'emsc:9': 'emsc:9' })
  })

  it('assigns the same keys to the same sequence of groups', () => {
    const run = () => {
      const table = new IdentityTable()
      return [ids(table, [['b'], ['a']]), ids(table, [['a', 'b'], ['c']]), ids(table, [['c', 'a'], ['b']])]
    }
    expect(run()).toEqual(run())
  })

  it('leaves the original alone when a clone assigns', () => {
    const table = new IdentityTable()
    ids(table, [['usgs:1']])
    const copy = table.clone()
    ids(copy, [['emsc:9', 'usgs:1']])
    expect(copy.aliasOf('Quake', 'emsc:9')).toBe('usgs:1')
    expect(table.aliasOf('Quake', 'emsc:9')).toBeUndefined()
  })

  it('forgets the oldest absent keys beyond its bound', () => {
    const table = new IdentityTable(2)
    ids(table, [['a'], ['b'], ['c']])
    ids(table, [['d']])
    expect(['a', 'b', 'c', 'd'].map((key) => table.aliasOf('Quake', key))).toEqual([undefined, 'b', 'c', 'd'])
  })
})

describe('deliverable', () => {

  it('keeps the events a delta can show: a merged id leaving with its survivor staying, a split with both ends present', () => {
    const events = [
      { type: 'merged' as const, entityType: 'Quake', from: 'b', into: 'a' },
      { type: 'merged' as const, entityType: 'Quake', from: 'b', into: 'a' },
      { type: 'merged' as const, entityType: 'Quake', from: 'x', into: 'y' },
      { type: 'split' as const, entityType: 'Quake', from: 'a', into: 'c' },
      { type: 'split' as const, entityType: 'Quake', from: 'a', into: 'gone' },
    ]
    expect(deliverable(events, new Set(['a', 'b']), new Set(['a', 'c']))).toEqual([
      { type: 'merged', from: 'b', into: 'a' },
      { type: 'split', from: 'a', into: 'c' },
    ])
  })
})
