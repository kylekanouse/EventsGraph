import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import http from 'http'
import { AddressInfo } from 'net'
import { Server } from 'socket.io'
import { io as connect, Socket as ClientSocket } from 'socket.io-client'
import initializeSocketIO from '../../socket'
import { buildRegistry } from '../../sources'
import RoomRegistry from '../RoomRegistry'
import { cleanName } from '../presence'

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const pose = (x: number) => ({ head: { p: [x, 1.6, 300], q: [0, 0, 0, 1] } })

describe('rooms and presence over Socket.IO', () => {

  let server: http.Server
  let io: Server
  let url: string
  const rooms = new RoomRegistry({ capacity: 3, minPoseIntervalMs: 45 })
  const sockets: ClientSocket[] = []

  const client = async (): Promise<ClientSocket & { events: Array<[string, any]> }> => {
    const socket = connect(url, { transports: ['websocket'], forceNew: true }) as ClientSocket & { events: Array<[string, any]> }
    socket.events = []
    socket.onAny((event, payload) => socket.events.push([event, payload]))
    sockets.push(socket)
    await new Promise<void>((resolve) => socket.once('connect', () => resolve()))
    return socket
  }

  const join = (socket: ClientSocket, room: string, name?: string): Promise<any> => socket.emitWithAck('joinRoom', { room, name })

  const received = (socket: { events: Array<[string, any]> }, event: string): any[] => socket.events.filter(([e]) => e === event).map(([, p]) => p)

  beforeAll(async () => {
    server = http.createServer()
    io = new Server(server)
    initializeSocketIO(io, buildRegistry(), undefined, rooms)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })

  afterEach(async () => {
    sockets.splice(0).forEach((socket) => socket.close())
    await wait(50)
  })

  afterAll(async () => {
    io.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  it('tells each participant who is there, without revealing connection ids', async () => {
    const a = await client(), b = await client()
    const joinedA = await join(a, 'demo', 'Ann')
    const joinedB = await join(b, 'demo', 'Bo')

    expect(joinedA).toMatchObject({ ok: true, room: 'demo', you: { name: 'Ann' }, participants: [] })
    expect(joinedB.participants).toEqual([{ id: joinedA.you.id, name: 'Ann', color: joinedA.you.color }])
    expect(joinedB.you.color).not.toBe(joinedA.you.color)
    expect([joinedA.you.id, joinedB.you.id]).not.toContain(a.id)
    expect([joinedA.you.id, joinedB.you.id]).not.toContain(b.id)

    await wait(50)
    expect(received(a, 'participantJoined')).toEqual([joinedB.you])
  })

  it('relays poses to the others in the room only, and drops invalid or too-frequent ones', async () => {
    const a = await client(), b = await client(), c = await client()
    await join(a, 'demo')
    const joinedB = await join(b, 'demo')
    await join(c, 'elsewhere')

    b.emit('pose', pose(1))
    await wait(60)
    b.emit('pose', pose(2))
    b.emit('pose', pose(3))
    b.emit('pose', { head: { p: [1, 2, 'x'], q: [0, 0, 0, 1] } })
    b.emit('pose', { head: { p: [1e9, 0, 0], q: [0, 0, 0, 1] } })
    await wait(100)

    expect(received(a, 'participantMoved')).toEqual([{ id: joinedB.you.id, pose: pose(1) }, { id: joinedB.you.id, pose: pose(2) }])
    expect(received(b, 'participantMoved')).toEqual([])
    expect(received(c, 'participantMoved')).toEqual([])

    const d = await client()
    const joinedD = await join(d, 'demo')
    expect(joinedD.participants.find((p: any) => p.id === joinedB.you.id).pose).toEqual(pose(2))
  })

  it('refuses a full room, a bad room name, and cleans display names', async () => {
    const [a, b, c, d] = [await client(), await client(), await client(), await client()]
    await join(a, 'full'); await join(b, 'full'); await join(c, 'full')
    expect(await join(d, 'full')).toEqual({ ok: false, reason: 'room full is full (3)' })
    expect((await join(d, 'Bad Name!')).ok).toBe(false)
    expect((await join(d, 'other', '\u0007  Zed  ')).you.name).toBe('Zed')
    expect(cleanName('', 'Guest 2')).toBe('Guest 2')
  })

  it('tells the others when someone leaves or disconnects, and forgets an empty room', async () => {
    const a = await client(), b = await client(), c = await client()
    await join(a, 'demo')
    const joinedB = await join(b, 'demo')
    const joinedC = await join(c, 'demo')

    await b.emitWithAck('leaveRoom', {})
    c.close()
    await wait(100)
    expect(received(a, 'participantLeft').map((p) => p.id).sort()).toEqual([joinedB.you.id, joinedC.you.id].sort())

    a.close()
    await wait(100)
    expect(rooms.get('demo')).toBeUndefined()
  })

  it('moves a participant who joins another room', async () => {
    const a = await client(), b = await client()
    await join(a, 'one')
    const joinedB = await join(b, 'one')
    await join(b, 'two')
    await wait(50)
    expect(received(a, 'participantLeft')).toEqual([{ id: joinedB.you.id }])
    expect(rooms.get('two')?.size).toBe(1)
  })

  it('carries presence, never data: a feed one participant opens reaches no one else', async () => {
    const a = await client(), b = await client()
    await join(a, 'demo'); await join(b, 'demo')
    a.emit('getGraphFeed', JSON.stringify({ collection: 'basicnetwork', context: 'basicnetwork-live', isStream: true, params: {} }))
    await wait(1500)
    expect(received(a, 'graphMessage').length).toBeGreaterThan(0)
    expect(b.events.filter(([e]) => ['graphMessage', 'feedOpened'].includes(e))).toEqual([])
  })
})
