import { describe, it, expect } from 'vitest'
import { Payload, validateSnapshot } from '../../../contract'
import GraphState from '../GraphState'
import Session, { FeedOpener, SessionEvent } from '../Session'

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

  it('applies a delta with identity events that fit it, and rejects one whose merged id stays', () => {
    const state = graph()
    expect(state.applyDelta({ removeNodes: ['b'] }, [{ type: 'merged', from: 'b', into: 'c' }])).toEqual({ ok: true })
    const before = state.toGraph()
    expect(state.applyDelta({ upsertNodes: [{ id: 'a', label: 'A' }] }, [{ type: 'merged', from: 'a', into: 'c' }])).toEqual({ ok: false, reason: 'merged a, which this delta does not remove' })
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

describe('a session applying a feed to its graph', () => {

  const open = async () => {
    const events: SessionEvent[] = []
    const session = new Session('s1')
    session.on((event) => events.push(event))
    let sink: (payload: Payload) => void = () => {}
    const opener: FeedOpener = {
      prepare: async () => ({ start: async (s) => { sink = s; return () => {} } }),
    }
    const sub = await session.open({ oracle: 'o', context: 'c', params: {} }, opener)
    return { events, send: (p: Payload) => sink(p), sub: sub! }
  }

  it('sends what the graph accepts, reports what it rejects, and keeps seqs contiguous', async () => {
    const { events, send, sub } = await open()

    send({ type: 'snapshot', graph: { nodes: [{ id: 'a' }, { id: 'b' }], links: [{ source: 'a', target: 'b' }] } })
    send({ type: 'delta', delta: { upsertLinks: [{ source: 'a', target: 'q' }] } })
    send({ type: 'activity', activity: activity({ node: 'q' }) })
    send({ type: 'delta', delta: { upsertNodes: [{ id: 'q' }], upsertLinks: [{ source: 'a', target: 'q' }] } })
    send({ type: 'activity', activity: activity({ node: 'q' }) })

    const messages = events.flatMap((e) => e.type === 'PayloadApplied' ? [e.message] : [])
    expect(messages.map((m) => [m.type, m.seq])).toEqual([['snapshot', 1], ['delta', 2], ['activity', 3]])

    expect(events.filter((e) => e.type === 'PayloadRejected')).toEqual([
      { type: 'PayloadRejected', feed: sub.feed, messageType: 'delta', reason: 'link a→q: unknown target node q' },
      { type: 'PayloadRejected', feed: sub.feed, messageType: 'activity', reason: 'unknown node q' },
    ])
    expect(sub.graph.toGraph().nodes.map((n) => n.id)).toEqual(['a', 'b', 'q'])
    expect(sub.isOpen).toBe(true)
  })
})

describe('a session\'s domain events', () => {

  it('opens, answers before starting the source, and ends a feed with its reason', async () => {
    const events: SessionEvent[] = []
    const order: string[] = []
    const session = new Session('s1')
    session.on((event) => { events.push(event); order.push(event.type) })
    const opener: FeedOpener = {
      prepare: async () => ({ start: async (sink) => { order.push('started'); sink({ type: 'error', code: 'x', message: 'gone' }); return () => {} } }),
    }
    await session.open({ oracle: 'o', context: 'c', params: { n: 1 } }, opener, (answer) => order.push(answer.ok ? 'answered' : 'refused'))
    expect(order).toEqual(['answered', 'FeedOpened', 'started', 'PayloadApplied', 'FeedEnded'])
    expect(events[0]).toMatchObject({ type: 'FeedOpened', oracle: 'o', context: 'c', params: { n: 1 } })
    expect(events[2]).toMatchObject({ type: 'FeedEnded', status: 'failed', reason: 'gone' })
    expect(session.openFeeds).toEqual([])
  })

  it('answers a refusal and opens nothing when the opener cannot prepare the feed', async () => {
    const events: SessionEvent[] = []
    const session = new Session('s1')
    session.on((event) => events.push(event))
    const answers: unknown[] = []
    const opener: FeedOpener = { prepare: async () => { throw new Error('no such context') } }
    expect(await session.open({ oracle: 'o', context: 'c', params: {} }, opener, (answer) => answers.push(answer))).toBeUndefined()
    expect(answers).toEqual([{ ok: false, reason: 'no such context' }])
    expect(events).toEqual([])
  })
})
