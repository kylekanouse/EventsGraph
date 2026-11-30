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
  activity: { counts: {}, errors60s: 0, means: {}, fields: [], recent: [] },
})

const fakeScene = (): SceneCommands => ({
  resolveNode: (name) => name === 'a' || name === 'Alpha' ? { ok: true, ref: { node: 'a' } } : { ok: false, reason: `no node ${name} in the scene` },
  exists: (ref) => 'node' in ref ? ref.node === 'a' : ref.link.source === 'a' && ref.link.target === 'b',
  focus: (ref) => ({ ok: true, focused: ref }),
  filterKinds: () => ({ shown: 1, hidden: 0 }),
  chooseView: (id) => id === 'map' ? { ok: true, view: id } : { ok: false, reason: `no view ${id}` },
  home: vi.fn(),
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
    expect(await send({ command: 'openFeed', request: { oracle: 'o', context: 'c', params: {} } })).toEqual({ ok: true, feed: 'f1' })
    expect(await send({ command: 'nope' })).toEqual({ ok: false, reason: 'unknown command nope' })

    control.dispose()
    expect(emit).toHaveBeenLastCalledWith('agentControl', { allow: false })
  })
})
