import { describe, it, expect } from 'vitest'
import EventLog from '../EventLog'
import Semantics from '../Semantics'
import { buildNodeDetails } from '../EntityDetails'
import { clean, compactDetails, queryScene, refName } from '../sceneCommands'
import { Scheduler } from '../store'
import { context, fakeReader, nodes } from './fixtures'

const scheduler: Scheduler = { now: () => 5_000_000, setTimeout: () => 0, clearTimeout: () => {} }

describe('scene commands', () => {

  it('cleans source text: control characters out, cut to a length', () => {
    expect(clean('a\nb\u0000c', 100)).toBe('a b c')
    expect(clean('x'.repeat(10), 5)).toBe('xxxx…')
    expect(clean(undefined, 5)).toBe('')
  })

  it('queries nodes of a kind by field value, sorted by a field', () => {
    const reader = fakeReader([...nodes, { id: 'svc-9', label: 'Service 9', kind: 'service', attrs: { status: 'ok', weight: 9 } }])
    const semantics = new Semantics(context)
    const all = queryScene(reader, semantics, { kind: 'service', sort: 'weight' })
    expect(all.total).toBe(3)
    expect(all.rows.map((row) => row.ref)).toEqual([{ node: 'svc-9' }, { node: 'svc-7' }, { node: 'svc-8' }])
    expect(queryScene(reader, semantics, { kind: 'service', sort: 'weight', order: 'asc' }).rows.map((row) => row.title)).toEqual(['Service 8', 'Service 7', 'Service 9'])
    expect(queryScene(reader, semantics, { kind: 'service', where: { status: 'DEGRADED' } }).rows.map((row) => row.title)).toEqual(['Service 7'])
    expect(queryScene(reader, semantics, { kind: 'service', limit: 1 }).rows).toHaveLength(1)
    expect(all.rows[1].values).toEqual(expect.arrayContaining([expect.objectContaining({ key: 'weight', value: '4' })]))
  })

  it('names a sort or filter field no node of the kind has, with the fields they do have', () => {
    const reader = fakeReader()
    const semantics = new Semantics(context)
    const sorted = queryScene(reader, semantics, { kind: 'service', sort: 'weight_count' })
    expect(sorted).toMatchObject({ total: 0, rows: [], unknownField: { key: 'weight_count' } })
    expect(sorted.unknownField?.fields).toEqual(expect.arrayContaining(['status', 'weight']))
    expect(queryScene(reader, semantics, { kind: 'service', where: { colour: 'red' } }).unknownField?.key).toBe('colour')
    expect(queryScene(reader, semantics, { kind: 'nothing', sort: 'weight' })).toEqual({ total: 0, rows: [] })
  })

  it('compacts details to fields with values, connections and actions, naming entities as asked', () => {
    const log = new EventLog({ scheduler })
    log.activity({ id: 'c', at: '2026-11-28T00:00:00Z', kind: 'error', node: 'svc-7' })
    const details = buildNodeDetails('svc-7', {
      reader: fakeReader(), log, semantics: new Semantics(context),
      actions: () => [{ id: 'nearby', label: 'Nearby', effect: 'read' }, { id: 'open', label: 'Open', effect: 'navigate', url: 'https://x.example' }],
    })
    const compact = compactDetails(details, (ref) => `<${refName(ref)}>`)
    expect(compact).toMatchObject({ entity: '<svc-7>', title: 'Service 7', kind: 'service' })
    expect((compact.fields as Array<{ key: string }>).map((field) => field.key)).toEqual(expect.arrayContaining(['status', 'weight']))
    expect(compact.connections).toEqual(expect.arrayContaining([expect.objectContaining({ entity: '<gateway>', direction: 'in' })]))
    expect(compact.actions).toEqual([{ id: 'nearby', label: 'Nearby' }])
    expect(JSON.stringify(compact)).not.toContain('https://')
  })
})
