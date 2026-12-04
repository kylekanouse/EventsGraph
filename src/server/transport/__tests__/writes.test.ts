import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import http from 'http'
import { AddressInfo } from 'net'
import { Server } from 'socket.io'
import { io as connect, Socket as ClientSocket } from 'socket.io-client'
import { CONTRACT_VERSION, RunIntentAnswer, SourceManifest } from '../../../contract'
import { DEFAULT_POLICY } from '../../sources/boundary'
import { OracleAdapter } from '../../sources/OracleAdapter'
import OracleRegistry from '../../sources/OracleRegistry'
import initializeSocketIO from '../socket'

const manifest: SourceManifest = {
  contractVersion: CONTRACT_VERSION,
  oracle: { id: 'ops', label: 'Ops' },
  contexts: [{
    id: 'live', label: 'Live', streamable: true, params: { type: 'object', properties: {} },
    intents: [{ intent: 'acknowledge', label: 'Acknowledge', effect: 'write', result: 'message', confirm: 'Acknowledge {label}?' }],
  }],
}

describe('writes over the viewer protocol', () => {

  let server: http.Server
  let io: Server
  let socket: ClientSocket
  let feed: string
  const run = vi.fn(async () => ({ type: 'message' as const, text: 'acknowledged' }))

  beforeAll(async () => {
    const adapter: OracleAdapter = {
      id: 'ops',
      manifest: () => manifest,
      open: (_c, _p, sink) => { sink({ type: 'snapshot', graph: { nodes: [{ id: 'a', label: 'Alarm A' }], links: [] } }); return () => {} },
      run,
    }
    const registry = new OracleRegistry()
    registry.register(adapter, { ...DEFAULT_POLICY, actions: { allow: [], write: [], allowWrite: ['acknowledge'] } })
    server = http.createServer()
    io = new Server(server)
    initializeSocketIO(io, registry)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    socket = connect(`http://127.0.0.1:${(server.address() as AddressInfo).port}`, { transports: ['websocket'], forceNew: true })
    await new Promise<void>((resolve) => socket.once('connect', () => resolve()))
    const opened = await socket.emitWithAck('openFeed', { oracle: 'ops', context: 'live', params: {} })
    feed = opened.feed
  })

  afterAll(async () => {
    socket.close()
    io.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  const ask = (): Promise<RunIntentAnswer> => socket.emitWithAck('runIntent', { feed, intent: 'acknowledge', target: { node: 'a' }, params: {} })

  it('answers a write with its text and a token, runs it once on confirmIntent, and refuses the token again', async () => {
    const asked = await ask()
    expect(asked).toMatchObject({ ok: true, result: { type: 'confirm', text: 'Acknowledge Alarm A?' } })
    const token = asked.ok && asked.result.type === 'confirm' ? asked.result.token : ''
    expect(run).not.toHaveBeenCalled()
    expect(await socket.emitWithAck('confirmIntent', { token })).toEqual({ ok: true, result: { type: 'message', text: 'acknowledged' } })
    expect(await socket.emitWithAck('confirmIntent', { token })).toEqual({ ok: false, reason: 'no write is waiting for that confirmation' })
    expect(run).toHaveBeenCalledTimes(1)
  })

  it('cancels a waiting write with cancelIntent', async () => {
    run.mockClear()
    const asked = await ask()
    const token = asked.ok && asked.result.type === 'confirm' ? asked.result.token : ''
    expect(await socket.emitWithAck('cancelIntent', { token })).toEqual({ ok: true })
    expect(await socket.emitWithAck('cancelIntent', { token })).toEqual({ ok: false })
    expect(await socket.emitWithAck('confirmIntent', { token })).toMatchObject({ ok: false })
    expect(run).not.toHaveBeenCalled()
  })

  it('takes nothing but the token in a confirmation, so the page cannot change what runs', async () => {
    expect(await socket.emitWithAck('confirmIntent', { token: 't', params: { minutes: 5 } })).toEqual({ ok: false, reason: 'Invalid request: a confirmation is its token alone' })
  })
})
