import { describe, it, expect, vi, afterEach } from 'vitest'
import { Payload } from '../../../contract'
import Session, { FeedOpener, SessionEvent } from '../Session'
import { BoundaryEvent } from '../FeedHealth'

const scripted = () => {
  let sink: (payload: Payload) => void = () => {}
  let report: (event: BoundaryEvent) => void = () => {}
  const opener: FeedOpener = {
    prepare: async () => ({
      start: async (s, r) => { sink = s; report = r || (() => {}); return () => {} },
    }),
  }
  return { opener, send: (payload: Payload) => sink(payload), report: (type: BoundaryEvent['type']) => report({ type, at: Date.parse('2026-11-28T12:00:00Z') }) }
}

describe('feed health', () => {

  afterEach(() => { vi.useRealTimers() })

  it('counts boundary reports and session outcomes, and sends them at most once per interval, only when changed', async () => {
    vi.useFakeTimers()
    const session = new Session('s', { healthIntervalMs: 1000 })
    const events: SessionEvent[] = []
    session.on((event) => events.push(event))
    const source = scripted()
    const sub = await session.open({ oracle: 'o', context: 'c', params: {} }, source.opener)
    const health = () => events.filter((e): e is Extract<SessionEvent, { type: 'FeedHealthChanged' }> => e.type === 'FeedHealthChanged').map((e) => e.health)

    source.report('received')
    source.send({ type: 'snapshot', graph: { nodes: [{ id: 'a' }], links: [] } })
    source.report('received')
    source.send({ type: 'delta', delta: { upsertLinks: [{ source: 'a', target: 'missing' }] } })
    source.report('invalid')
    source.report('rateLimited')
    expect(health()).toEqual([])

    vi.advanceTimersByTime(1000)
    expect(health()).toEqual([{
      feed: sub?.feed, received: 2, applied: 1, invalid: 1, rateLimited: 1, rejected: 1, lastPayloadAt: '2026-11-28T12:00:00.000Z',
    }])

    vi.advanceTimersByTime(5000)
    expect(health()).toHaveLength(1)

    source.report('received')
    session.closeFeed(sub?.feed as string)
    vi.advanceTimersByTime(5000)
    expect(health()).toHaveLength(1)
  })

  it('drops backlog activities that name nothing in the snapshot one by one, keeps the snapshot, and records source time', async () => {
    vi.useFakeTimers()
    const session = new Session('s', { healthIntervalMs: 1000 })
    const events: SessionEvent[] = []
    session.on((event) => events.push(event))
    const source = scripted()
    await session.open({ oracle: 'o', context: 'c', params: {} }, source.opener)
    const at = '2026-11-28T00:00:00Z'
    source.send({
      type: 'snapshot', graph: { nodes: [{ id: 'a' }, { id: 'b' }], links: [{ source: 'a', target: 'b' }] }, at,
      activities: [{ id: '1', at, kind: 'request', source: 'a', target: 'b' }, { id: '2', at, kind: 'request', node: 'ghost' }],
    })
    const applied = events.find((e): e is Extract<SessionEvent, { type: 'PayloadApplied' }> => e.type === 'PayloadApplied')
    expect(applied?.message.type === 'snapshot' && applied.message.activities?.map((a) => a.id)).toEqual(['1'])
    vi.advanceTimersByTime(1000)
    const health = events.find((e): e is Extract<SessionEvent, { type: 'FeedHealthChanged' }> => e.type === 'FeedHealthChanged')?.health
    expect(health).toMatchObject({ applied: 1, invalid: 1, sourceAt: at })
  })
})
