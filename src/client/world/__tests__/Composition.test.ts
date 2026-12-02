import { describe, expect, it, vi } from 'vitest'
import { FeedEnded, Message, Node, OpenFeedRequest } from '../../../contract'
import { askable } from '../../viewmodel/composition'
import Composition, { ExtraFeeds } from '../Composition'
import { createInlineComposerPort } from '../composerPort'

const message = (feed: string, seq: number, payload: Record<string, unknown>): Message => ({ contractVersion: '8', feed, seq, ...payload } as Message)

const SNAPSHOT = message('f1', 7, { type: 'snapshot', graph: { nodes: [{ id: 'Quake:usgs:us1', kind: 'Quake', label: 'M4.8' }], links: [] } })

const held = (messages: Message[]) => {
  const nodes = new Map<string, Node>()
  messages.forEach((m) => {
    if (m.type === 'snapshot') { nodes.clear(); m.graph.nodes.forEach((n) => nodes.set(n.id, n)) }
    if (m.type === 'delta') { m.delta.removeNodes?.forEach((id) => nodes.delete(id)); m.delta.upsertNodes?.forEach((n) => nodes.set(n.id, n)) }
  })
  return nodes
}

const fakeFeeds = () => {
  const handlers = new Map<string, { message(message: Message): void, ended(ended: FeedEnded): void }>()
  const closed: string[] = []
  const feeds: ExtraFeeds = {
    openExtra: async (_request: OpenFeedRequest, h) => { handlers.set('f2', h); return { ok: true, feed: 'f2' } },
    closeExtra: (feed) => { closed.push(feed) },
    fetchManifests: async () => [],
  }
  return { feeds, handlers, closed }
}

const setup = () => {
  const out: Message[] = []
  const extra = fakeFeeds()
  const ports: number[] = []
  const composition = new Composition((m) => out.push(m), extra.feeds, () => { ports.push(1); return createInlineComposerPort() })
  return { composition, out, ports, ...extra }
}

describe('Composition', () => {

  it('hands the server\'s messages to the scene untouched, and starts no worker, until something is added', () => {
    const { composition, out, ports } = setup()
    composition.server(SNAPSHOT)
    expect(out).toEqual([SNAPSHOT])
    expect(ports).toEqual([])
  })

  it('starts composing from what the scene holds, on the same feed with a later seq', () => {
    const { composition, out } = setup()
    composition.server(SNAPSHOT)
    composition.server(message('f1', 8, { type: 'delta', delta: { upsertNodes: [{ id: 'svc', kind: 'service' }] } }))
    composition.addFile({ name: 'mine.json', text: JSON.stringify({ nodes: [{ id: 'n1', kind: 'note', label: 'Note' }], links: [] }), format: 'graph' })
    const composed = out.slice(2)
    expect(composed.every((m) => m.feed === 'f1' && m.seq > 8)).toBe(true)
    expect([...held(out).keys()].sort()).toEqual(['Quake:usgs:us1', 'browser:note:n1', 'svc'])
    expect(composition.store.get().sources).toEqual([{ id: 'local-1', label: 'mine.json', kind: 'file', detail: 'mine.json, read once', status: 'live', entities: 1 }])
    composition.server(message('f1', 9, { type: 'delta', delta: { upsertNodes: [{ id: 'svc-2', kind: 'service' }] } }))
    expect(held(out).has('svc-2')).toBe(true)
    composition.remove('local-1')
    expect([...held(out).keys()].sort()).toEqual(['Quake:usgs:us1', 'svc', 'svc-2'])
    expect(composition.store.get().sources).toEqual([])
  })

  it('refuses, saying why, bindings that are not a translation and additions before any context is open', () => {
    const { composition } = setup()
    expect(() => composition.addFile({ name: 'a.json', text: '{}', format: 'graph' })).toThrow(/open a context first/)
    composition.server(SNAPSHOT)
    expect(() => composition.addUrl({ url: 'https://example.org/a.json', transport: 'fetch', format: 'translation', translation: '{ nope' })).toThrow(/not JSON/)
    expect(() => composition.addUrl({ url: 'https://example.org/a.json', transport: 'fetch', format: 'translation', translation: '{"entities": 3}' })).toThrow(/not a translation/)
    expect(composition.store.get().sources).toEqual([])
  })

  it('shows a file that is not a graph as failed, without changing the scene', () => {
    const { composition, out } = setup()
    composition.server(SNAPSHOT)
    composition.addFile({ name: 'bad.json', text: 'not json at all', format: 'graph' })
    expect(composition.store.get().sources[0]).toMatchObject({ status: 'failed', error: 'bad.json is not JSON or JSON lines' })
    expect([...held(out).keys()]).toEqual(['Quake:usgs:us1'])
  })

  it('merges another server context beside the open one, and closes its feed on removal', async () => {
    const { composition, out, handlers, closed } = setup()
    composition.server(SNAPSHOT)
    await composition.addContext({ oracle: 'basicnetwork', context: 'live', params: {} }, 'Network: Live')
    handlers.get('f2')?.message(message('f2', 1, { type: 'snapshot', graph: { nodes: [{ id: 'Quake:usgs:us1', kind: 'Quake', attrs: { felt: 4 } }, { id: 'host:a', kind: 'host' }], links: [] } }))
    const nodes = held(out)
    expect(nodes.get('Quake:usgs:us1')?.attrs).toMatchObject({ felt: 4 })
    expect(nodes.has('browser:host:a')).toBe(true)
    expect(composition.store.get().sources).toMatchObject([{ id: 'f2', kind: 'context', status: 'live' }])
    composition.remove('f2')
    expect(closed).toEqual(['f2'])
    expect(held(out).has('browser:host:a')).toBe(false)
  })

  it('stops polling a URL once it is removed', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ nodes: [{ id: 'n1', kind: 'note' }], links: [] }) }))
    vi.stubGlobal('fetch', fetch)
    try {
      const { composition } = setup()
      composition.server(SNAPSHOT)
      composition.addUrl({ url: 'https://example.org/graph.json', transport: 'fetch', intervalSec: 10, format: 'graph' })
      await vi.advanceTimersByTimeAsync(10_000)
      expect(fetch).toHaveBeenCalledTimes(2)
      composition.remove('local-1')
      await vi.advanceTimersByTimeAsync(30_000)
      expect(fetch).toHaveBeenCalledTimes(2)
    } finally {
      vi.unstubAllGlobals()
      vi.useRealTimers()
    }
  })
})

describe('askable', () => {
  it('lets only the server\'s own entities be asked of the server', () => {
    expect(askable({ node: 'Quake:usgs:us1' })).toBe(true)
    expect(askable({ node: 'browser:note:n1' })).toBe(false)
    expect(askable({ link: { source: 'svc', target: 'browser:note:n1' } })).toBe(false)
  })
})
