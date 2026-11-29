import { describe, expect, it } from 'vitest'
import { Message, Node } from '../../../contract'
import { PAYLOAD_FIXTURES } from '../../../compose/__tests__/payloadFixtures'
import Composer, { LocalStatus } from '../Composer'

const message = (seq: number, payload: Record<string, unknown>): Message => ({ contractVersion: '4', feed: 'f1', seq, ...payload } as Message)

const SERVER_SNAPSHOT = message(1, { type: 'snapshot', graph: {
  nodes: [{ id: 'Quake:usgs:us1', kind: 'Quake', label: 'M4.8 Vanuatu', desc: 'from the server', attrs: { magnitude: 4.8 } }, { id: 'svc-1', kind: 'service', label: 'Billing' }],
  links: [{ source: 'svc-1', target: 'Quake:usgs:us1', kind: 'watches', label: 'watches' }],
} })

const held = (messages: Message[]) => {
  const nodes = new Map<string, Node>()
  messages.forEach((m) => {
    if (m.type === 'snapshot') { nodes.clear(); m.graph.nodes.forEach((n) => nodes.set(n.id, n)) }
    if (m.type === 'delta') { m.delta.removeNodes?.forEach((id) => nodes.delete(id)); m.delta.upsertNodes?.forEach((n) => nodes.set(n.id, n)) }
  })
  return nodes
}

const setup = () => {
  const out: Message[] = [], statuses: LocalStatus[] = []
  const composer = new Composer((m) => out.push(m), (s) => statuses.push(s))
  composer.server(SERVER_SNAPSHOT)
  return { composer, out, statuses }
}

describe('Composer', () => {

  it('passes the server\'s messages through until there is something to add', () => {
    const { composer, out } = setup()
    expect(out).toEqual([SERVER_SNAPSHOT])
    expect(composer.composing).toBe(false)
  })

  it('overlays a source this browser reads on the server\'s world, keeping the server\'s ids and fields', () => {
    const { composer, out } = setup()
    composer.addLocal({ id: 'mine', label: 'Mine', format: 'translation', translation: { entities: [{ type: 'Quake', from: 'features', key: "@concat('usgs:', id)", properties: { felt: 'felt' } }] } })
    composer.local('mine', { features: [{ id: 'us1', felt: 12 }, { id: 'us9', felt: 3 }] })
    const nodes = held(out)
    expect(nodes.get('Quake:usgs:us1')).toMatchObject({ kind: 'Quake', label: 'M4.8 Vanuatu', desc: 'from the server', attrs: { magnitude: 4.8, felt: 12, via: 'server + this browser' } })
    expect(nodes.get('browser:Quake:usgs:us9')).toMatchObject({ kind: 'Quake', attrs: { felt: 3, via: 'fetched by this browser' } })
    expect(nodes.get('svc-1')?.attrs?.via).toBe('server')
    const seqs = out.map((m) => m.seq)
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b))
    expect(new Set(seqs).size).toBe(seqs.length)
  })

  it('keeps composing the server\'s later changes, and goes back to the server\'s world when the source is removed', () => {
    const { composer, out } = setup()
    composer.addLocal({ id: 'mine', label: 'Mine', format: 'graph' })
    composer.local('mine', { nodes: [{ id: 'extra', kind: 'note', label: 'Note' }], links: [] })
    composer.server(message(2, { type: 'delta', delta: { upsertNodes: [{ id: 'svc-2', kind: 'service' }] } }))
    composer.server(message(3, { type: 'activity', activity: { id: 'a1', at: '2026-11-29T00:00:00Z', kind: 'call', node: 'svc-2' } }))
    expect([...held(out).keys()].sort()).toEqual(['Quake:usgs:us1', 'browser:note:extra', 'svc-1', 'svc-2'])
    expect(out.at(-1)).toMatchObject({ type: 'activity', activity: { node: 'svc-2' } })
    composer.remove('mine')
    expect([...held(out).keys()].sort()).toEqual(['Quake:usgs:us1', 'svc-1', 'svc-2'])
    expect(out.every((m, i) => i === 0 || m.seq > out[i - 1].seq)).toBe(true)
  })

  it('merges an extra server feed after the current one', () => {
    const { composer, out } = setup()
    composer.extra('second', 'Second', message(1, { type: 'snapshot', graph: { nodes: [{ id: 'svc-1', kind: 'service', attrs: { owner: 'team-a' } }, { id: 'svc-9', kind: 'service' }], links: [] } }))
    const nodes = held(out)
    expect(nodes.get('svc-1')?.attrs).toMatchObject({ owner: 'team-a', via: 'server' })
    expect(nodes.has('browser:service:svc-9')).toBe(true)
  })

  it('judges a local graph by the same payload fixtures the server\'s boundary does', () => {
    PAYLOAD_FIXTURES.forEach(({ name, raw, accepted, nodeUrl }) => {
      const { composer, out, statuses } = setup()
      composer.addLocal({ id: 'mine', label: 'Mine', format: 'graph' })
      composer.local('mine', (raw as { graph: unknown }).graph)
      expect(statuses.at(-1)?.error === undefined, name).toBe(accepted)
      if (accepted) { expect(held(out).get('browser:Node:a')?.url, name).toBe(nodeUrl) }
    })
  })

  it('reports a translation it cannot read, and an answer it cannot place', () => {
    const { composer, statuses } = setup()
    composer.addLocal({ id: 'bad', label: 'Bad', format: 'translation', translation: { entities: [{ type: 'Q', from: 'x', key: '@nope(id)' }] } })
    expect(statuses.at(-1)?.error).toMatch(/nope/)
    composer.addLocal({ id: 'graph', label: 'Graph', format: 'graph' })
    composer.local('graph', { not: 'a graph' })
    expect(statuses.at(-1)?.error).toMatch(/not a contract snapshot/)
  })
})
