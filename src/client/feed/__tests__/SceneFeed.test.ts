import { describe, it, expect, beforeEach, vi } from 'vitest'
import { CONTRACT_VERSION, Message } from '../../../contract'
import SceneFeed from '../SceneFeed'
import { SceneRenderer } from '../../engine/scene/SceneRenderer'
import Semantics from '../../viewmodel/Semantics'

const envelope = (seq: number) => ({ contractVersion: CONTRACT_VERSION, feed: 'f', seq })

const createRenderer = () => {
  const calls: Array<[string, unknown]> = []
  let size = 0
  const renderer = {
    get size() { return size },
    applySnapshot: (snapshot: unknown) => { calls.push(['snapshot', snapshot]); size = 2 },
    applyDelta: (delta: unknown) => { calls.push(['delta', delta]); return { ok: true } },
    emitActivity: (activity: unknown) => { calls.push(['activity', activity]) },
    setEncoding: (encoding: unknown) => { calls.push(['encoding', encoding]) },
  } as unknown as SceneRenderer
  return { renderer, calls }
}

describe('SceneFeed', () => {

  const createProgress = () => ({ hideLoader: vi.fn<() => void>(), updateProgress: vi.fn<(progress: number) => void>(), firstData: vi.fn<() => void>() })

  let progress: ReturnType<typeof createProgress>

  beforeEach(() => { progress = createProgress() })

  it('applies snapshots, deltas and activities to the renderer, keeping each feed position', () => {
    const { renderer, calls } = createRenderer()
    const feed = new SceneFeed(renderer, progress)
    const activity = { id: 'x', at: '2026-11-28T00:00:00Z', kind: 'ping', node: 'a' }

    feed.apply({ ...envelope(1), type: 'snapshot', graph: { nodes: [{ id: 'a', kind: 'svc' }, { id: 'b' }], links: [{ source: 'a', target: 'b' }] } })
    feed.apply({ ...envelope(2), type: 'delta', delta: { removeNodes: ['b'] } })
    feed.apply({ ...envelope(3), type: 'activity', activity })

    expect(calls).toEqual([
      ['snapshot', { feed: 'f', seq: 1, nodes: [{ id: 'a', kind: 'svc' }, { id: 'b' }], links: [{ source: 'a', target: 'b' }] }],
      ['delta', { feed: 'f', seq: 2, removeNodes: ['b'] }],
      ['activity', activity],
    ])
  })

  it('plays the first-data cue only for an empty scene, and drives the loader', () => {
    const { renderer } = createRenderer()
    const feed = new SceneFeed(renderer, progress)

    feed.apply({ ...envelope(1), type: 'snapshot', graph: { nodes: [{ id: 'a' }], links: [] } })
    feed.apply({ ...envelope(2), type: 'delta', delta: { upsertNodes: [{ id: 'b' }] } })
    feed.apply({ ...envelope(3), type: 'progress', progress: 0.5 })
    feed.apply({ ...envelope(4), type: 'complete' })

    expect(progress.firstData).toHaveBeenCalledTimes(1)
    expect(progress.updateProgress).toHaveBeenCalledWith(0.5)
    expect(progress.hideLoader).toHaveBeenCalledTimes(3)
  })

  it('drops a message outside the contract and tells observers why', () => {
    const { renderer, calls } = createRenderer()
    const feed = new SceneFeed(renderer, progress)
    const onInvalid = vi.fn<(reason: string) => void>(), onMessage = vi.fn()
    feed.observe({ onMessage, onInvalid })
    feed.apply({ ...envelope(1), type: 'snapshot', graph: { nodes: [{ id: '' }], links: [] } } as Message)
    expect(calls).toEqual([])
    expect(onMessage).not.toHaveBeenCalled()
    expect(onInvalid.mock.calls[0][0]).toMatch(/graph\.nodes\.0\.id/)
  })

  it('gives observers each message with the scene changes, and previous records only when asked', () => {
    const records: Record<string, { id: string, attrs?: Record<string, string> }> = { a: { id: 'a', attrs: { status: 'ok' } } }
    const changes = { addedNodes: [], removedNodes: [], updatedNodes: ['a'], addedLinks: [], removedLinks: [], updatedLinks: [] }
    const renderer = {
      size: 1,
      record: (id: string) => records[id],
      applyDelta: () => ({ ok: true, changes }),
      emitActivity: () => {},
    } as unknown as SceneRenderer
    const feed = new SceneFeed(renderer, progress)
    const plain = vi.fn(), diffs = vi.fn()
    feed.observe({ onMessage: plain })
    const off = feed.observe({ wantsPrevious: true, onMessage: diffs })

    feed.apply({ ...envelope(1), type: 'delta', delta: { upsertNodes: [{ id: 'a', attrs: { status: 'down' } }] } })
    expect(plain.mock.calls[0][1]).toEqual({ changes, previous: new Map([['a', records.a]]) })
    expect(diffs.mock.calls[0][1].previous.get('a')).toEqual({ id: 'a', attrs: { status: 'ok' } })

    off()
    feed.apply({ ...envelope(2), type: 'delta', delta: { upsertNodes: [{ id: 'a' }] } })
    expect(plain.mock.calls[1][1]).toEqual({ changes, previous: undefined })
    expect(diffs).toHaveBeenCalledTimes(1)
  })

  it('reports a delta the scene refused', () => {
    const renderer = { size: 1, applyDelta: () => ({ ok: false, reason: 'stale' }) } as unknown as SceneRenderer
    const feed = new SceneFeed(renderer, progress)
    const onMessage = vi.fn()
    feed.observe({ onMessage })
    feed.apply({ ...envelope(1), type: 'delta', delta: {} })
    expect(onMessage.mock.calls[0][1]).toEqual({ rejected: 'stale' })
  })

  it('draws from meaning, with a new encoding for each new reading of it', () => {
    const { renderer, calls } = createRenderer()
    const feed = new SceneFeed(renderer, progress)
    feed.setEncoding(new Semantics())
    feed.setEncoding()
    expect(calls.map(([kind]) => kind)).toEqual(['encoding', 'encoding'])
    expect(calls[0][1]).not.toBe(calls[1][1])
  })
})
