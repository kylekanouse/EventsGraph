import { describe, it, expect } from 'vitest'
import { ManifestContext } from '../../../contract'
import EventLog from '../EventLog'
import Semantics from '../Semantics'
import { buildHoverSummary, buildLinkDetails, buildNodeDetails, buildOverview, nodeOrder } from '../EntityDetails'
import ViewFilter from '../ViewFilter'
import { Scheduler } from '../store'
import { context, fakeReader } from './fixtures'

// The same context with what its fields mean declared.
const served: ManifestContext = { ...context, fields: { node: [{ key: 'status', label: 'Status', role: 'health', health: { ok: 'ok', degraded: 'warning', down: 'critical' } }, { key: 'weight', label: 'Weight', role: 'magnitude', show: 'primary', domain: [1, 10] }] } }

const scheduler: Scheduler = { now: () => 5_000_000, setTimeout: () => 0, clearTimeout: () => {} }

const inputs = () => {
  const log = new EventLog({ scheduler })
  log.activity({ id: 'a', at: '2026-11-28T00:00:00Z', kind: 'request', source: 'gateway', target: 'svc-7', magnitude: 0.4 })
  log.activity({ id: 'b', at: '2026-11-28T00:00:00Z', kind: 'request', source: 'gateway', target: 'svc-7', magnitude: 0.6 })
  log.activity({ id: 'c', at: '2026-11-28T00:00:00Z', kind: 'error', outcome: 'error', node: 'svc-7' })
  log.touch(['svc-7'])
  return { reader: fakeReader(), log, semantics: new Semantics(served), source: { oracle: 'Example remote source', context: 'Services' } }
}

describe('Semantics (inferred)', () => {

  it('orders fields by meaning and says what each drives because of it', () => {
    const semantics = new Semantics(served)
    const fields = semantics.fields('node', { owner: 'team-1', weight: 4, status: 'ok' })
    expect(fields.map((f) => [f.key, f.role, f.sets, f.basis])).toEqual([
      ['status', 'health', ['ring'], 'declared'],
      ['weight', 'primary', ['size'], 'declared'],
      ['owner', 'detail', undefined, 'inferred'],
    ])
    expect(new Semantics(context).fields('node', { status: 'ok' }).map((f) => [f.role, f.basis])).toEqual([['detail', 'inferred'], ['detail', 'inferred']])
    expect(semantics.fields('node', {}).map((f) => f.display)).toEqual(['—', '—'])
  })

  it('reads kinds, relations and error activities without declarations', () => {
    const semantics = new Semantics()
    expect(semantics.kindLabel('service', true)).toBe('Services')
    expect(semantics.relationPhrase('calls', 'in')).toBe('← calls')
    expect(semantics.outcomeOf({ kind: 'Error' })).toBe('ok')
    expect(semantics.outcomeOf({ kind: 'request' })).toBe('ok')
  })
})

describe('EntityDetails', () => {

  it('names the kinds of activity in words, the viewer\'s own included', () => {
    const { log, ...rest } = inputs()
    log.activity({ id: 'w', at: '2026-11-28T00:00:00Z', kind: 'healthWorsened', node: 'svc-7' })
    expect(buildNodeDetails('svc-7', { ...rest, log }).activity.labels).toMatchObject({ healthWorsened: 'Health worsened' })
  })

  it('builds a node inspector: key fields with what they set, connections with direction, and recent activity', () => {
    const details = buildNodeDetails('svc-7', inputs())
    expect(details.header).toMatchObject({ title: 'Service 7', kind: 'service', kindLabel: 'Service', id: 'svc-7', updated: { at: 5_000_000, basis: 'received' } })
    expect(details.summary.map((f) => [f.label, f.display, f.sets])).toEqual([['Status', 'degraded', ['ring']], ['Weight', '4', ['size']]])
    expect(details.connections.map((c) => [c.title, c.phrase, c.requests60s])).toEqual([['Gateway', '← calls', 2], ['Database', '→ reads', 0]])
    expect(details.activity).toMatchObject({ counts: { request: 2, error: 1 }, errors60s: 1, means: { request: 0.5 } })
    expect(details.activity.recent).toHaveLength(3)
    expect(details.actions).toEqual([])
  })

  it('offers only http(s) node links, and says a removed node was removed', () => {
    const base = inputs()
    const reader = fakeReader([{ id: 'x', url: 'https://example.com/x' }, { id: 'y', url: 'javascript:alert(1)' }], [])
    expect(buildNodeDetails('x', { ...base, reader }).actions).toEqual([{ id: 'open-url', label: 'Open link', effect: 'navigate', url: 'https://example.com/x' }])
    expect(buildNodeDetails('y', { ...base, reader }).actions).toEqual([])
    const before = buildNodeDetails('svc-7', base)
    const gone = buildNodeDetails('svc-7', { ...base, reader: fakeReader([], []) }, before)
    expect(gone).toMatchObject({ removed: true, header: { title: 'Service 7' } })
  })

  it('builds a link inspector naming both ends', () => {
    const details = buildLinkDetails({ source: 'gateway', target: 'svc-7' }, inputs())
    expect(details.header).toMatchObject({ title: 'Gateway → Service 7', kind: 'calls' })
    expect(details.connections.map((c) => c.title)).toEqual(['Gateway', 'Service 7'])
    expect(details.activity.counts).toEqual({ request: 2 })
  })

  it('summarises hover in at most three values, and the scene by kind with the worst nodes first', () => {
    const asked = buildHoverSummary({ node: 'svc-7' }, { ...inputs(), actions: () => [{ id: 'describe', label: 'Details', effect: 'read' }, { id: 'nearby', label: 'Quakes nearby', effect: 'read' }, { id: 'open', label: 'Open', effect: 'navigate', url: 'https://example.com' }] })
    expect(asked?.asks).toEqual(['Quakes nearby'])
    const hover = buildHoverSummary({ node: 'svc-7' }, inputs())
    expect(hover?.values.map((v) => v.key)).toEqual(['status', 'weight'])
    expect(hover?.errors60s).toBe(1)
    const overview = buildOverview(inputs())
    expect(overview.kinds.map((k) => [k.label, k.count])).toEqual([['Services', 2], ['Database', 1], ['Gateway', 1], ['No kind', 1]])
    expect(overview.worst[0]).toEqual({ ref: { node: 'svc-7' }, title: 'Service 7', errors60s: 1, health: 'warning' })
  })

  it('orders previous and next over visible nodes by title', () => {
    expect(nodeOrder(inputs(), (node) => node.kind !== 'service')).toEqual([{ node: 'db' }, { node: 'gateway' }, { node: 'loose' }])
  })
})

describe('ViewFilter', () => {

  it('dims all but an isolated node and its neighbours, marks the selection active, and lets hidden win', () => {
    const filter = new ViewFilter()
    const reader = fakeReader()
    filter.isolate({ node: 'svc-7' })
    expect(Object.fromEntries(filter.states(reader, { node: 'svc-7' }, (id) => id === 'db'))).toEqual({
      gateway: 'default', db: 'hidden', 'svc-7': 'active', 'svc-8': 'dimmed', loose: 'dimmed',
    })
    filter.isolate(undefined)
    expect(Object.fromEntries(filter.states(reader, undefined, () => false))).toEqual({ gateway: 'default', db: 'default', 'svc-7': 'default', 'svc-8': 'default', loose: 'default' })
  })
})
