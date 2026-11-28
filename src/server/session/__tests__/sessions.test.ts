import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import http from 'http'
import { AddressInfo } from 'net'
import { Server } from 'socket.io'
import { io as connect, Socket as ClientSocket } from 'socket.io-client'
import initializeSocketIO from '../../socket'
import SessionRegistry from '../SessionRegistry'

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const once = <T>(socket: ClientSocket, event: string, timeoutMs: number = 3000): Promise<T> => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error(`no ${event} within ${timeoutMs} ms`)), timeoutMs)
  socket.once(event, (payload: T) => { clearTimeout(timer); resolve(payload) })
})

const streamRequest = (requestId: string) => JSON.stringify({ collection: 'basicnetwork', context: 'basicnetwork-operations', isStream: true, params: {}, requestId })

const feedRequest = (requestId: string) => JSON.stringify({ collection: 'basicnetwork', context: 'basicnetwork-live', isStream: true, params: {}, contractVersion: '2', requestId })

describe('sessions over Socket.IO', () => {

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

  beforeAll(async () => {
    server = http.createServer()
    io = new Server(server)
    sessions = initializeSocketIO(io)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterAll(async () => {
    clients.forEach((socket) => socket.close())
    io.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  it('streams to two viewers at once, and closing one leaves the other running', async () => {

    const a = await client(), b = await client()
    const received = { a: [] as any[], b: [] as any[] }
    a.on('graphStream', (m: any) => received.a.push(m))
    b.on('graphStream', (m: any) => received.b.push(m))

    const openedA = once<any>(a, 'feedOpened'), openedB = once<any>(b, 'feedOpened')
    a.emit('getGraphDataStream', streamRequest('ra'))
    b.emit('getGraphDataStream', streamRequest('rb'))
    const [feedA, feedB] = await Promise.all([openedA, openedB])

    expect(feedA.requestId).toBe('ra')
    expect(feedB.requestId).toBe('rb')
    expect(feedA.feed).not.toBe(feedB.feed)

    await wait(1300)
    expect(received.a.length).toBeGreaterThanOrEqual(2)
    expect(received.a.every((m) => m.feed === feedA.feed)).toBe(true)
    expect(received.b.every((m) => m.feed === feedB.feed)).toBe(true)
    expect(received.a.map((m) => m.seq)).toEqual(received.a.map((_m, i) => i + 1))

    const closed = once<any>(a, 'feedClosed')
    a.emit('closeFeed', { feed: feedA.feed })
    expect((await closed).feed).toBe(feedA.feed)

    const countA = received.a.length, countB = received.b.length
    await wait(2200)
    expect(received.a.length).toBe(countA)
    expect(received.b.length).toBeGreaterThan(countB)
  }, 10000)

  it('keeps v2 feeds per viewer, each with its own feed id and seq from 1', async () => {

    const a = await client(), b = await client()
    const firstA = once<any>(a, 'graphMessage'), firstB = once<any>(b, 'graphMessage')
    a.emit('getGraphFeed', feedRequest('fa'))
    b.emit('getGraphFeed', feedRequest('fb'))

    const [ma, mb] = await Promise.all([firstA, firstB])
    expect(ma.type).toBe('snapshot')
    expect(ma.seq).toBe(1)
    expect(mb.seq).toBe(1)
    expect(ma.feed).not.toBe(mb.feed)
  })

  it('acknowledges closing every stream, and drops the session on disconnect', async () => {

    const a = await client()
    a.emit('getGraphDataStream', streamRequest('rc'))
    await once(a, 'feedOpened')
    const id = a.id as string
    expect(sessions.get(id)?.openFeeds.length).toBe(1)

    const acked = once(a, 'streamsClosed')
    a.emit('closeStream')
    await acked
    expect(sessions.get(id)?.openFeeds.length).toBe(0)

    a.close()
    await wait(200)
    expect(sessions.get(id)).toBeUndefined()
  })

  it('refuses a request outside the schema', async () => {
    const a = await client()
    const error = once<any>(a, 'error')
    a.emit('getGraphDataStream', JSON.stringify({ collection: '' }))
    expect((await error).message).toBe('Invalid request')
  })
})
