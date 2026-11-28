import { describe, it, expect } from 'vitest'
import { CONTRACT_VERSION, Message, validateSnapshot } from '../../../contract'
import { FeedSend } from '../../domain/IFeedContext'
import GraphState from '../GraphState'
import Session, { FeedSources } from '../Session'

const graph = () => {
  const state = new GraphState()
  expect(state.applySnapshot({
    nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
    links: [{ source: 'a', target: 'b' }, { source: 'b', target: 'c' }],
  })).toEqual({ ok: true })
  return state
}

const activity = (where: { node?: string, source?: string, target?: string }) => ({ id: 'x', at: '2026-11-28T00:00:00Z', kind: 'call', ...where })

describe('GraphState', () => {

  it('replaces the graph on a snapshot', () => {
    const state = graph()
    expect(state.applySnapshot({ nodes: [{ id: 'z' }], links: [] })).toEqual({ ok: true })
    expect(state.toGraph()).toEqual({ nodes: [{ id: 'z' }], links: [] })
  })

  it('rejects a snapshot with a dangling link or a repeated id, and keeps the graph it had', () => {
    const state = graph()
    expect(state.applySnapshot({ nodes: [{ id: 'a' }], links: [{ source: 'a', target: 'q' }] })).toEqual({ ok: false, reason: 'link a→q: unknown target node q' })
    expect(state.applySnapshot({ nodes: [{ id: 'a' }, { id: 'a' }], links: [] })).toEqual({ ok: false, reason: 'node a appears twice' })
    expect(state.nodeCount).toBe(3)
    expect(state.linkCount).toBe(2)
  })

  it('applies a delta: removals first, a removed node takes its links, upserts replace fields', () => {
    const state = graph()
    expect(state.applyDelta({
      removeNodes: ['c'],
      upsertNodes: [{ id: 'a', label: 'A' }, { id: 'd' }],
      upsertLinks: [{ source: 'a', target: 'd' }],
    })).toEqual({ ok: true })
    expect(state.toGraph()).toEqual({
      nodes: [{ id: 'a', label: 'A' }, { id: 'b' }, { id: 'd' }],
      links: [{ source: 'a', target: 'b' }, { source: 'a', target: 'd' }],
    })
  })

  it('rejects a delta that links to an unknown or removed node, and changes nothing', () => {
    const state = graph(), before = state.toGraph()
    expect(state.applyDelta({ upsertNodes: [{ id: 'd' }], upsertLinks: [{ source: 'd', target: 'q' }] }))
      .toEqual({ ok: false, reason: 'link d→q: unknown target node q' })
    expect(state.applyDelta({ removeNodes: ['a'], upsertLinks: [{ source: 'a', target: 'c' }] }).ok).toBe(false)
    expect(state.toGraph()).toEqual(before)
  })

  it('ignores removals of nodes and links it does not hold', () => {
    const state = graph()
    expect(state.applyDelta({ removeNodes: ['q'], removeLinks: [{ source: 'c', target: 'a' }] })).toEqual({ ok: true })
    expect(state.linkCount).toBe(2)
  })

  it('accepts activity on a node or link it holds, and rejects the rest', () => {
    const state = graph()
    expect(state.checkActivity(activity({ node: 'a' }))).toEqual({ ok: true })
    expect(state.checkActivity(activity({ source: 'a', target: 'b' }))).toEqual({ ok: true })
    expect(state.checkActivity(activity({ node: 'q' }))).toEqual({ ok: false, reason: 'unknown node q' })
    expect(state.checkActivity(activity({ source: 'b', target: 'a' }))).toEqual({ ok: false, reason: 'unknown link b→a' })
  })

  it('rejects a snapshot or delta that would grow the graph past its limits', () => {
    const state = new GraphState({ maxNodes: 3, maxLinks: 2 })
    expect(state.applySnapshot({ nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }], links: [] }).ok).toBe(false)
    expect(state.applySnapshot({ nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c' }], links: [{ source: 'a', target: 'b' }] }).ok).toBe(true)
    expect(state.applyDelta({ upsertNodes: [{ id: 'd' }] })).toEqual({ ok: false, reason: 'the graph would hold 4 nodes, above 3' })
    expect(state.applyDelta({ removeNodes: ['c'], upsertNodes: [{ id: 'd' }] }).ok).toBe(true)
    expect(state.applyDelta({ upsertLinks: [{ source: 'b', target: 'd' }, { source: 'd', target: 'a' }] }).ok).toBe(false)
    expect(state.applyDelta({ removeLinks: [{ source: 'a', target: 'b' }], upsertLinks: [{ source: 'b', target: 'd' }, { source: 'd', target: 'a' }] }).ok).toBe(true)
    expect(state.applyDelta({ removeNodes: ['a'], upsertLinks: [{ source: 'b', target: 'a' }] }).ok).toBe(false)
  })
})

describe('validateSnapshot', () => {
  it('refuses a repeated link', () => {
    expect(validateSnapshot({ nodes: [{ id: 'a' }, { id: 'b' }], links: [{ source: 'a', target: 'b' }, { source: 'a', target: 'b' }] }))
      .toBe('link a→b appears twice')
  })
})

describe('a session applying a v2 feed to its graph', () => {

  const envelope = { contractVersion: CONTRACT_VERSION, feed: 'from-source', seq: 0 }

  const open = async () => {
    const emitted: Array<{ event: string, payload: any }> = []
    const session = new Session('s1', { emit: (event, payload) => emitted.push({ event, payload }) })
    let send: FeedSend = () => {}
    const sources: FeedSources = {
      getDataStream: () => {},
      openFeed: (_request, s) => { send = s; return () => {} },
    }
    const sub = await session.openV2Feed({ collection: 'o', context: 'c', isStream: true, params: {} }, sources)
    return { emitted, send: (m: Partial<Message>) => send({ ...envelope, ...m } as Message), sub: sub! }
  }

  it('sends what the graph accepts, reports what it rejects, and keeps seqs contiguous', async () => {
    const { emitted, send, sub } = await open()

    send({ type: 'snapshot', graph: { nodes: [{ id: 'a' }, { id: 'b' }], links: [{ source: 'a', target: 'b' }] } })
    send({ type: 'delta', delta: { upsertLinks: [{ source: 'a', target: 'q' }] } })
    send({ type: 'activity', activity: activity({ node: 'q' }) })
    send({ type: 'delta', delta: { upsertNodes: [{ id: 'q' }], upsertLinks: [{ source: 'a', target: 'q' }] } })
    send({ type: 'activity', activity: activity({ node: 'q' }) })

    const messages = emitted.filter((e) => e.event === 'graphMessage').map((e) => e.payload)
    expect(messages.map((m) => [m.type, m.seq])).toEqual([['snapshot', 1], ['delta', 2], ['activity', 3]])

    expect(emitted.filter((e) => e.event === 'feedRejected').map((e) => e.payload)).toEqual([
      { feed: sub.feed, type: 'delta', reason: 'link a→q: unknown target node q' },
      { feed: sub.feed, type: 'activity', reason: 'unknown node q' },
    ])
    expect(sub.graph?.toGraph().nodes.map((n) => n.id)).toEqual(['a', 'b', 'q'])
    expect(sub.isOpen).toBe(true)
  })
})
