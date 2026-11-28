import { describe, it, expect, beforeEach, vi } from 'vitest'
import { CONTRACT_VERSION, Message } from '../../../contract'
import SceneFeed from '../SceneFeed'
import { SceneRenderer } from '../../engine/scene/SceneRenderer'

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

  it('drops a message outside the contract', () => {
    const { renderer, calls } = createRenderer()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    new SceneFeed(renderer, progress).apply({ ...envelope(1), type: 'snapshot', graph: { nodes: [{ id: '' }], links: [] } } as Message)
    expect(calls).toEqual([])
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })

  it("switches between a profile's encoding and the default", () => {
    const { renderer, calls } = createRenderer()
    const feed = new SceneFeed(renderer, progress)
    feed.setEncodingProfile({ nodes: [{ color: '#ff0000' }] })
    feed.setEncodingProfile(undefined)
    expect(calls.map(([kind]) => kind)).toEqual(['encoding', 'encoding'])
    expect(calls[0][1]).not.toBe(calls[1][1])
  })
})
