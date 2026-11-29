import { describe, it, expect } from 'vitest'
import EventLog from '../EventLog'
import Semantics from '../Semantics'
import { buildHoverSummary, buildLinkDetails, buildNodeDetails, buildOverview, nodeOrder } from '../EntityDetails'
import { legendFromEncoding } from '../legend'
import ViewFilter from '../ViewFilter'
import { Scheduler } from '../store'
import { context, fakeReader, nodes, profile } from './fixtures'

const scheduler: Scheduler = { now: () => 5_000_000, setTimeout: () => 0, clearTimeout: () => {} }

const inputs = () => {
  const log = new EventLog({ scheduler })
  log.activity({ id: 'a', at: '2026-11-28T00:00:00Z', kind: 'request', source: 'gateway', target: 'svc-7', magnitude: 0.4 })
  log.activity({ id: 'b', at: '2026-11-28T00:00:00Z', kind: 'request', source: 'gateway', target: 'svc-7', magnitude: 0.6 })
  log.activity({ id: 'c', at: '2026-11-28T00:00:00Z', kind: 'error', node: 'svc-7' })
  log.touch(['svc-7'])
  return { reader: fakeReader(), log, semantics: new Semantics(context), source: { oracle: 'Example remote source', context: 'Services' } }
}

describe('Semantics (inferred)', () => {

  it('orders encoding-referenced fields first and says what each sets', () => {
    const semantics = new Semantics(context)
    const fields = semantics.fields('node', { owner: 'team-1', weight: 4, status: 'ok' })
    expect(fields.map((f) => [f.key, f.role, f.sets])).toEqual([
      ['status', 'primary', ['colour']],
      ['weight', 'primary', ['size']],
      ['owner', 'detail', undefined],
    ])
    expect(fields.every((f) => f.basis === 'inferred')).toBe(true)
    expect(semantics.fields('node', {}).map((f) => f.display)).toEqual(['—', '—'])
  })

  it('reads kinds, relations and error activities without declarations', () => {
    const semantics = new Semantics()
    expect(semantics.kindLabel('service', true)).toBe('Services')
    expect(semantics.relationPhrase('calls', 'in')).toBe('← calls')
    expect(semantics.outcomeOf({ kind: 'Error' })).toBe('error')
    expect(semantics.outcomeOf({ kind: 'request' })).toBe('ok')
  })
})

describe('EntityDetails', () => {

  it('builds a node inspector: key fields with what they set, connections with direction, and recent activity', () => {
    const details = buildNodeDetails('svc-7', inputs())
    expect(details.header).toMatchObject({ title: 'Service 7', kind: 'service', kindLabel: 'Service', id: 'svc-7', updated: { at: 5_000_000, basis: 'received' } })
    expect(details.summary.map((f) => [f.label, f.display, f.sets])).toEqual([['Status', 'degraded', ['colour']], ['Weight', '4', ['size']]])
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
    expect(overview.worst).toEqual([{ ref: { node: 'svc-7' }, title: 'Service 7', errors60s: 1 }])
  })

  it('orders previous and next over visible nodes by title', () => {
    expect(nodeOrder(inputs(), (node) => node.kind !== 'service')).toEqual([{ node: 'db' }, { node: 'gateway' }, { node: 'loose' }])
  })
})

describe('legend', () => {

  it('has a row for every colour on screen: rule colours, mapped values, and sampled defaults', () => {
    const sections = legendFromEncoding(profile, nodes, (node) => node.id === 'loose' ? [1, 0, 0] : undefined)
    const section = (title: string) => sections.find((s) => s.title === title)?.rows.map((r) => [r.label, r.swatch, r.detail])
    expect(section('Kinds')?.map(([label]) => label)).toEqual(['service', 'database', 'gateway', 'no kind'])
    expect(section('Node colour')).toEqual([
      ['gateway', '#58a6ff', undefined],
      ['database', '#bc8cff', undefined],
      ['status: ok', '#3fb950', 'service'],
      ['status: degraded', '#d29922', 'service'],
      ['status: down', '#f85149', 'service'],
      ['status: other', '#8b949e', 'service'],
      ['no kind', [1, 0, 0], 'default colour'],
    ])
    expect(section('Node size')).toEqual([['by weight 1 → 10 (sqrt)', undefined, 'service']])
    expect(section('Link colour')).toEqual([['reads', '#6e7681', undefined]])
    expect(section('Activity')).toEqual([['request', '#58a6ff', 'moves along a link'], ['error', '#f85149', 'pulses on a node']])
  })

  it('names mapped values the colour map labels, and leaves the rest as property and value', () => {
    const labelled = { ...profile, nodes: profile.nodes?.map((rule) => rule.color && typeof rule.color === 'object' ? { ...rule, color: { ...rule.color, labels: { ok: 'Healthy' } } } : rule) }
    const sections = legendFromEncoding(labelled, nodes, () => undefined)
    expect(sections.find((s) => s.title === 'Node colour')?.rows.map((r) => r.label).slice(2, 4)).toEqual(['Healthy', 'status: degraded'])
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
