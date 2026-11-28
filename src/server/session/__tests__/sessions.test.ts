import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import http from 'http'
import { AddressInfo } from 'net'
import { Server } from 'socket.io'
import { io as connect, Socket as ClientSocket } from 'socket.io-client'
import initializeSocketIO from '../../transport/socket'
import SessionRegistry from '../SessionRegistry'
import { buildRegistry } from '../../sources'

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const once = <T>(socket: ClientSocket, event: string, timeoutMs: number = 3000): Promise<T> => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`no ${event} within ${timeoutMs} ms`)), timeoutMs)
  socket.once(event, (payload: T) => { clearTimeout(timer); resolve(payload) })
})

const live = { oracle: 'basicnetwork', context: 'basicnetwork-live', params: {} }

const dummy = { oracle: 'dummydata', context: 'dummydata-basic', params: {} }

type Answer = { ok: true, feed: string } | { ok: false, reason: string }

describe('the viewer protocol over Socket.IO', () => {

  let server: http.Server
  let io: Server
  let sessions: SessionRegistry
  let url: string
  const clients: ClientSocket[] = []

  const client = async (): Promise<ClientSocket> => {
    const socket = connect(url, { transports: ['websocket'], forceNew: true })
    clients.push(socket)
    await once(socket, 'connect')
    return socket
  }

  const open = (socket: ClientSocket, request: unknown): Promise<Answer> => socket.emitWithAck('openFeed', request)

  beforeAll(async () => {
    server = http.createServer()
    io = new Server(server)
    sessions = initializeSocketIO(io, buildRegistry())
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(async () => {
    clients.forEach((socket) => socket.close())
    io.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  it('answers the open before the feed\'s first message, even when the source sends at once', async () => {
    const a = await client()
    const order: string[] = []
    a.on('feedMessage', (m: any) => order.push(`message:${m.type}`))
    a.emit('openFeed', dummy, (answer: Answer) => order.push(answer.ok ? 'ack' : 'refused'))
    await once(a, 'feedEnded')
    expect(order).toEqual(['ack', 'message:snapshot', 'message:complete'])
  })

  it('streams to two viewers at once, and closing one leaves the other running', async () => {

    const a = await client(), b = await client()
    const received = { a: [] as any[], b: [] as any[] }
    a.on('feedMessage', (m: any) => received.a.push(m))
    b.on('feedMessage', (m: any) => received.b.push(m))

    const [feedA, feedB] = await Promise.all([open(a, live), open(b, live)])
    if (!feedA.ok || !feedB.ok) { throw new Error('refused') }
    expect(feedA.feed).not.toBe(feedB.feed)

    await wait(1300)
    expect(received.a.length).toBeGreaterThanOrEqual(2)
    expect(received.a.every((m) => m.feed === feedA.feed)).toBe(true)
    expect(received.b.every((m) => m.feed === feedB.feed)).toBe(true)
    expect(received.a.map((m) => m.seq)).toEqual(received.a.map((_m, i) => i + 1))

    const ended = once<any>(a, 'feedEnded')
    expect(await a.emitWithAck('closeFeed', { feed: feedA.feed })).toEqual({ ok: true })
    expect(await ended).toEqual({ feed: feedA.feed, status: 'closed' })

    const countA = received.a.length, countB = received.b.length
    await wait(2200)
    expect(received.a.length).toBe(countA)
    expect(received.b.length).toBeGreaterThan(countB)
  }, 10000)

  it('switches feeds without delivering anything more from the old one', async () => {
    const a = await client()
    const received: any[] = []
    a.on('feedMessage', (m: any) => received.push(m))

    const first = await open(a, live)
    if (!first.ok) { throw new Error('refused') }
    a.emit('closeFeed', { feed: first.feed })
    const second = await open(a, live)
    if (!second.ok) { throw new Error('refused') }

    const switchedAt = received.length
    await wait(1300)
    expect(received.slice(switchedAt).length).toBeGreaterThan(0)
    expect(received.slice(switchedAt).every((m) => m.feed === second.feed)).toBe(true)
  }, 5000)

  it('closes every feed on request, and drops the session on disconnect', async () => {
    const a = await client()
    const opened = await open(a, live)
    if (!opened.ok) { throw new Error('refused') }
    const id = a.id as string
    expect(sessions.get(id)?.openFeeds.length).toBe(1)

    expect(await a.emitWithAck('closeFeeds', {})).toEqual({ ok: true, closed: [opened.feed] })
    expect(sessions.get(id)?.openFeeds.length).toBe(0)

    a.close()
    await wait(200)
    expect(sessions.get(id)).toBeUndefined()
  })

  it('refuses a request outside the schema, an unknown context, and params outside its schema', async () => {
    const a = await client()
    expect(await open(a, { oracle: '' })).toMatchObject({ ok: false, reason: expect.stringContaining('Invalid request') })
    expect(await open(a, { ...dummy, collection: 'dummydata' })).toMatchObject({ ok: false })
    expect(await open(a, { ...live, context: 'nowhere' })).toEqual({ ok: false, reason: 'basicnetwork has no context nowhere' })
    expect(await open(a, { ...dummy, params: { variant: 'nope' } })).toEqual({ ok: false, reason: 'variant must be one of basic, request, singleNode' })
    expect(sessions.get(a.id as string)?.openFeeds.length).toBe(0)
  })

  it('refuses a fifth open feed', async () => {
    const a = await client()
    for (let i = 0; i < 4; i++) { expect((await open(a, live)).ok).toBe(true) }
    expect(await open(a, live)).toEqual({ ok: false, reason: 'At most 4 open feeds per session' })
  })
})
