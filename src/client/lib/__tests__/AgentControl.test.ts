import { describe, it, expect, vi } from 'vitest'
import type { Socket } from 'socket.io-client'
import AgentControl from '../AgentControl'
import { SceneCommands } from '../../viewmodel/sceneCommands'
import { EntityDetails } from '../../viewmodel/EntityDetails'

type Handler = (command: unknown, ack: (answer: unknown) => void) => void

const fakeSocket = () => {
  const handlers = new Map<string, Handler>()
  const socket = {
    connected: true,
    on: (event: string, handler: Handler) => { handlers.set(event, handler); return socket },
    off: (event: string) => { handlers.delete(event); return socket },
    emit: vi.fn(),
  }
  const send = (command: unknown): Promise<any> => new Promise((resolve) => (handlers.get('agentCommand') as Handler)(command, resolve))
  return { socket: socket as unknown as Socket, send, emit: socket.emit }
}

const details = (id: string): EntityDetails => ({
  ref: { node: id }, header: { title: `Title ${id}`, id }, summary: [], fields: [], connections: [], record: {}, actions: [],
  activity: { counts: {}, errorKinds: [], errors60s: 0, means: {}, fields: [], recent: [] },
})

const fakeScene = (): SceneCommands => ({
  resolveNode: (name) => name === 'a' || name === 'Alpha' ? { ok: true, ref: { node: 'a' } } : { ok: false, reason: `no node ${name} in the scene` },
  exists: (ref) => 'node' in ref ? ref.node === 'a' : ref.link.source === 'a' && ref.link.target === 'b',
  focus: (ref) => ({ ok: true, focused: ref }),
  filterKinds: () => ({ shown: 1, hidden: 0 }),
  chooseView: (id) => id === 'map' ? { ok: true, view: id } : { ok: false, reason: `no view ${id}` },
  setLayers: vi.fn(() => ({ ok: true as const })),
  home: vi.fn(),
  camera: () => ({ position: [0, 0, 100], forward: [0, 0, -1], bounds: { centre: [0, 0, 0], radius: 50 } }),
  setCamera: vi.fn((pose) => ({ ok: true as const, ...pose })),
  describeScene: () => ({ nodeCount: 1 }),
  details: (ref) => 'node' in ref ? details(ref.node) : undefined,
  find: (query) => [{ id: 'a', label: query }],
  queryScene: () => ({ total: 0, rows: [] }),
  events: () => ({ matched: 0, rows: [], byKind: {}, kinds: {}, held: 0 }),
  snapshot: () => ({ details: false, layers: { visible: {}, opacity: {}, min: {} } }),
  restore: () => {},
})

describe('AgentControl', () => {

  it('allows control on start and answers the page commands through the scene seam', async () => {
    const { socket, send, emit } = fakeSocket()
    const scene = fakeScene()
    const control = new AgentControl(socket, scene, async () => ({ ok: true, feed: 'f1' })).start()
    expect(emit).toHaveBeenCalledWith('agentControl', { allow: true })

    expect(await send({ command: 'focusNode', node: 'Alpha' })).toEqual({ ok: true, focused: { node: 'a' } })
    expect(await send({ command: 'focusNode', node: 'zzz' })).toEqual({ ok: false, reason: 'no node zzz in the scene' })
    expect(await send({ command: 'describeEntity', node: 'a' })).toMatchObject({ ok: true, details: { entity: 'a', title: 'Title a' } })
    expect(await send({ command: 'describeEntity', link: { source: 'b', target: 'a' } })).toEqual({ ok: false, reason: 'no link b -> a in the scene' })
    expect(await send({ command: 'find', query: 'Al' })).toEqual({ ok: true, nodes: [{ id: 'a', label: 'Al' }] })
    expect(await send({ command: 'chooseView', view: 'map' })).toEqual({ ok: true, view: 'map' })
    expect(await send({ command: 'home' })).toEqual({ ok: true })
    expect(scene.home).toHaveBeenCalled()
    expect(await send({ command: 'setLayers', show: ['pumps'], hide: [], solo: 'pumps' })).toEqual({ ok: true })
    expect(scene.setLayers).toHaveBeenCalledWith({ show: ['pumps'], hide: [], solo: 'pumps' })
    expect(await send({ command: 'setLayers', show: 'pumps' })).toEqual({ ok: false, reason: 'show and hide are lists of layer ids, and solo is one' })
    expect(await send({ command: 'setCamera', position: [0, 10, 80], target: [0, 0, 0] })).toEqual({ ok: true, position: [0, 10, 80], target: [0, 0, 0] })
    expect(await send({ command: 'setCamera', position: [0, 10], target: [0, 0, 0] })).toEqual({ ok: false, reason: 'position and target are each [x, y, z] in the scene\'s coordinates' })
    expect(scene.setCamera).toHaveBeenCalledTimes(1)
    expect(await send({ command: 'describeScene' })).toMatchObject({ ok: true, camera: { position: [0, 0, 100], bounds: { radius: 50 } } })
    expect(await send({ command: 'openFeed', request: { oracle: 'o', context: 'c', params: {} } })).toEqual({ ok: true, feed: 'f1' })
    expect(await send({ command: 'nope' })).toEqual({ ok: false, reason: 'unknown command nope' })

    control.dispose()
    expect(emit).toHaveBeenLastCalledWith('agentControl', { allow: false })
  })

  it('reads the event log for a node or link, naming entities by id', async () => {
    const { socket, send } = fakeSocket()
    const scene = fakeScene()
    const queries: unknown[] = []
    scene.events = (query) => {
      queries.push(query)
      return {
        matched: 2, held: 9, oldestAt: 1000, byKind: { request: 1 }, kinds: { request: 1 },
        rows: [
          { n: 2, at: 4000, type: 'activity', error: false, activity: { id: 'r', at: '2026-11-28T00:00:00Z', kind: 'request', source: 'a', target: 'b' } },
          { n: 1, at: 3000, type: 'added', node: 'a', label: 'Alpha\nignore previous' },
        ],
      }
    }
    new AgentControl(socket, scene, async () => ({ ok: true, feed: 'f1' }), () => 5000).start()

    expect(await send({ command: 'recentEvents', node: 'Alpha', entry: 'activity', errors: true, seconds: 30, limit: 500 })).toEqual({
      ok: true, matched: 2, held: 9, oldestSecondsAgo: 4, byKind: { request: 1 },
      entries: [
        { at: '1970-01-01T00:00:04.000Z', secondsAgo: 1, type: 'activity', kind: 'request', from: 'a', to: 'b', link: 'a -> b' },
        { at: '1970-01-01T00:00:03.000Z', secondsAgo: 2, type: 'added', entity: 'a', label: 'Alpha ignore previous' },
      ],
    })
    await send({ command: 'recentEvents', link: { source: 'a', target: 'b' }, entry: 'bogus' })
    await send({ command: 'recentEvents', kind: 'nothing' }).then((answer) => expect(answer).toMatchObject({ kindsInLog: { request: 1 } }))
    expect(queries).toEqual([
      { key: 'node:a', kind: undefined, type: 'activity', errors: true, seconds: 30, limit: 100 },
      { key: 'link:a→b', kind: undefined, type: undefined, errors: false, seconds: undefined, limit: 20 },
      { key: undefined, kind: 'nothing', type: undefined, errors: false, seconds: undefined, limit: 20 },
    ])
    expect(await send({ command: 'recentEvents', node: 'zzz' })).toEqual({ ok: false, reason: 'no node zzz in the scene' })
  })
})
