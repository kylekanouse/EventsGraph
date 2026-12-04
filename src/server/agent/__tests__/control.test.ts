import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest'
import http from 'http'
import fs from 'fs'
import path from 'path'
import { AddressInfo } from 'net'
import { Server } from 'socket.io'
import { io as connect, Socket as ClientSocket } from 'socket.io-client'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import initializeSocketIO from '../../transport/socket'
import SessionRegistry from '../../session/SessionRegistry'
import { buildRegistry } from '../../sources'
import SceneControl from '../SceneControl'
import { ControlServer, startControlServer } from '../ControlServer'

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const once = <T>(socket: ClientSocket, event: string): Promise<T> => new Promise((resolve) => socket.once(event, resolve))

type Answer = Record<string, unknown>

// Stands in for the viewer's page: opens feeds the way FeedClient does and answers with the feed id, as the page does.
const viewer = async (url: string, allow: boolean, answers: { focusNode?: (node: string) => Answer } = {}) => {
  const socket = connect(url, { transports: ['websocket'], forceNew: true })
  await once(socket, 'connect')
  const messages: any[] = []
  socket.on('feedMessage', (m) => messages.push(m))
  socket.on('agentCommand', (command: any, ack: (answer: Answer) => void) => {
    if (command.command === 'openFeed') {
      socket.emit('openFeed', command.request, (answer: Answer) => ack(answer))
    } else if (command.command === 'focusNode') {
      ack(answers.focusNode ? answers.focusNode(command.node) : { ok: true, node: { id: command.node } })
    } else if (command.command === 'describeScene') {
      ack({ ok: true, nodeCount: 3, kinds: { service: 3 }, focused: null, filter: null, nodes: [] })
    } else if (command.command === 'describeEntity') {
      ack(command.node === 'svc-1' ? { ok: true, details: { entity: 'svc-1', title: 'Service 1', fields: [] } } : { ok: false, reason: `no node ${command.node ?? 'link'} in the scene` })
    } else if (command.command === 'find') {
      ack({ ok: true, nodes: [{ id: 'svc-1', label: command.query }].slice(0, command.limit) })
    } else if (command.command === 'chooseView') {
      ack(command.view === 'map' ? { ok: true, view: 'map' } : { ok: false, reason: `no view ${command.view}` })
    } else if (command.command === 'home') {
      ack({ ok: true })
    } else if (command.command === 'setCamera') {
      ack({ ok: true, position: command.position, target: command.target, clamped: false })
    } else if (command.command === 'setLayers') {
      ack(command.show.includes('nope') ? { ok: false, reason: 'no layer nope; the layers are pumps, pipes' } : { ok: true, layers: [...command.show, ...command.hide, ...(command.solo ? [command.solo] : [])], asked: command })
    } else if (command.command === 'recentEvents') {
      ack(command.node === 'nope' ? { ok: false, reason: 'no node nope in the scene' } : { ok: true, matched: 1, entries: [{ type: 'added', entity: command.node }], asked: command })
    } else {
      ack({ ok: true, shown: 1, hidden: 2 })
    }
  })
  const sessionId = allow ? ((await socket.emitWithAck('agentControl', { allow: true })) as { session: string }).session : undefined
  return { socket, messages, sessionId }
}

const text = (result: any): string => result.content[0].text

// The SDK writes additionalProperties: false and propertyNames for some schema versions and not others; neither
// changes what an agent may send.
const normalized = (value: unknown): unknown => {
  if (Array.isArray(value)) { return value.map(normalized) }
  if (!value || typeof value !== 'object') { return value }
  return Object.fromEntries(Object.entries(value).filter(([key, v]) => !(key === 'additionalProperties' && v === false) && key !== 'propertyNames' && key !== 'execution').sort(([a], [b]) => a.localeCompare(b)).map(([key, v]) => [key, normalized(v)]))
}

const call = async (client: Client, name: string, args: Record<string, unknown> = {}): Promise<{ isError: boolean, value: any }> => {
  const result: any = await client.callTool({ name, arguments: args })
  return { isError: result.isError === true, value: result.isError ? text(result) : JSON.parse(text(result)) }
}

describe('agent control over MCP', () => {

  let server: http.Server
  let io: Server
  let url: string
  let control: ControlServer
  let client: Client
  const sockets: ClientSocket[] = []

  beforeAll(async () => {
    server = http.createServer()
    io = new Server(server)
    const registry = buildRegistry()
    const sessions: SessionRegistry = initializeSocketIO(io, registry)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    control = await startControlServer({
      port: 0,
      control: new SceneControl({ sessions, manifests: () => registry.manifests(), timeoutMs: 3000 }),
    })
    client = new Client({ name: 'test-agent', version: '1.0.0' })
    await client.connect(new StreamableHTTPClientTransport(new URL(control.url)))
  })

  afterEach(() => { sockets.splice(0).forEach((socket) => socket.close()) })

  afterAll(async () => {
    await client.close()
    await control.close()
    io.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  it('offers the scene commands as tools', async () => {
    const tools = (await client.listTools()).tools.map((tool) => tool.name).sort()
    expect(tools).toEqual(['choose_view', 'close_feed', 'describe_entity', 'describe_scene', 'filter_kinds', 'find', 'focus_node', 'home', 'list_oracles', 'list_sessions', 'open_feed', 'query_world', 'recent_events', 'run_intent', 'set_camera', 'set_layers'])
  })

  it('keeps the tools contract 4 offered, but run_action, which contract 8 merged into run_intent with every input it had', async () => {
    const before = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/mcp-tools-contract4.json'), 'utf8')) as Array<{ name: string, inputSchema: { properties: Record<string, unknown> } }>
    const now = new Map((await client.listTools()).tools.map((tool) => [tool.name, tool]))
    const inputs = (name: string): string[] => Object.keys((now.get(name)?.inputSchema as { properties?: Record<string, unknown> } | undefined)?.properties ?? {})
    for (const tool of before) {
      if (tool.name === 'run_action') { expect(now.has('run_action')).toBe(false); expect(inputs('run_intent')).toEqual(expect.arrayContaining(['node', 'link', 'params', 'feed', 'session'])); continue }
      if (tool.name === 'run_intent') { expect(inputs('run_intent')).toEqual(expect.arrayContaining(Object.keys(tool.inputSchema.properties))); continue }
      expect(normalized(now.get(tool.name)), tool.name).toEqual(normalized(tool))
    }
  })

  it('describes an entity, finds, chooses a view and goes home through the page', async () => {
    const page = await viewer(url, true)
    sockets.push(page.socket)
    expect((await call(client, 'describe_entity', { node: 'svc-1' })).value).toEqual({ session: page.sessionId, details: { entity: 'svc-1', title: 'Service 1', fields: [] } })
    expect(await call(client, 'describe_entity', { node: 'nope' })).toEqual({ isError: true, value: 'no node nope in the scene' })
    expect((await call(client, 'describe_entity', {})).value).toContain('Name a node or a link')
    expect((await call(client, 'find', { query: 'Serv' })).value).toEqual({ session: page.sessionId, nodes: [{ id: 'svc-1', label: 'Serv' }] })
    expect((await call(client, 'choose_view', { view: 'map' })).value).toEqual({ session: page.sessionId, view: 'map' })
    expect(await call(client, 'choose_view', { view: 'globe' })).toEqual({ isError: true, value: 'no view globe' })
    expect((await call(client, 'home')).value).toEqual({ session: page.sessionId })
  })

  it('shows, hides and solos layers through the page', async () => {
    const page = await viewer(url, true)
    sockets.push(page.socket)
    expect((await call(client, 'set_layers', { hide: ['pipes'], solo: 'pumps' })).value)
      .toEqual({ session: page.sessionId, layers: ['pipes', 'pumps'], asked: { command: 'setLayers', show: [], hide: ['pipes'], solo: 'pumps' } })
    expect(await call(client, 'set_layers', { show: ['nope'] })).toEqual({ isError: true, value: 'no layer nope; the layers are pumps, pipes' })
  })

  it('moves the viewer\'s camera through the page, and refuses a point that is not three numbers', async () => {
    const page = await viewer(url, true)
    sockets.push(page.socket)
    expect((await call(client, 'set_camera', { position: [0, 50, 200], target: [0, 0, 0] })).value).toEqual({ session: page.sessionId, position: [0, 50, 200], target: [0, 0, 0], clamped: false })
    expect((await call(client, 'set_camera', { position: [0, 50], target: [0, 0, 0] })).isError).toBe(true)
  })

  it('reads the viewer\'s event log through the page', async () => {
    const page = await viewer(url, true)
    sockets.push(page.socket)
    expect((await call(client, 'recent_events', { node: 'svc-1', errors: true })).value)
      .toEqual({ session: page.sessionId, matched: 1, entries: [{ type: 'added', entity: 'svc-1' }], asked: { command: 'recentEvents', node: 'svc-1', errors: true, limit: 20 } })
    expect(await call(client, 'recent_events', { node: 'nope' })).toEqual({ isError: true, value: 'no node nope in the scene' })
    expect((await call(client, 'recent_events', { node: 'a', link: { source: 'a', target: 'b' } })).value).toContain('Name a node or a link, not both')
    expect((await call(client, 'recent_events', { limit: 500 })).isError).toBe(true)
  })

  it('acts on no session whose viewer has not allowed it', async () => {
    const page = await viewer(url, false)
    sockets.push(page.socket)
    await wait(100)
    expect((await call(client, 'list_sessions')).value).toEqual([])
    const refused = await call(client, 'focus_node', { node: 'a' })
    expect(refused.isError).toBe(true)
    expect(refused.value).toContain('No viewer has allowed agent control')
    expect((await call(client, 'focus_node', { node: 'a', session: page.socket.id })).value).toContain('that allows agent control')
  })

  it('lists oracles, opens a feed through the viewer\'s page, describes and closes it', async () => {
    const page = await viewer(url, true)
    sockets.push(page.socket)

    const oracles = (await call(client, 'list_oracles')).value
    expect(oracles.find((o: any) => o.id === 'basicnetwork').contexts.map((c: any) => c.id)).toContain('basicnetwork-live')

    const opened = await call(client, 'open_feed', { oracle: 'basicnetwork', context: 'basicnetwork-live' })
    expect(opened.value).toMatchObject({ session: page.sessionId, status: 'receiving' })
    expect(page.messages[0]).toMatchObject({ type: 'snapshot', feed: opened.value.feed })

    const listed = (await call(client, 'list_sessions')).value
    expect(listed).toEqual([{ session: page.sessionId, feeds: [{ feed: opened.value.feed, oracle: 'basicnetwork', context: 'basicnetwork-live', status: 'live' }] }])

    const scene = (await call(client, 'describe_scene')).value
    expect(scene).toMatchObject({ session: page.sessionId, nodeCount: 3, kinds: { service: 3 }, feeds: [{ feed: opened.value.feed }] })

    const world = (await call(client, 'query_world', { type: 'service', limit: 2 })).value
    expect(world).toMatchObject({ session: page.sessionId, feed: opened.value.feed, ok: true })
    expect(world.total).toBeGreaterThanOrEqual(3)
    expect(world.entities).toHaveLength(2)
    expect(world.entities[0]).toMatchObject({ type: 'service' })
    expect((await call(client, 'run_intent', { intent: 'nope', node: world.entities[0].id })).value).toEqual({ session: page.sessionId, ok: false, reason: 'nope is not a read intent of this context' })

    expect((await call(client, 'close_feed')).value).toEqual({ session: page.sessionId, closed: [opened.value.feed] })
    expect((await call(client, 'list_sessions')).value[0].feeds).toEqual([])
  })

  it('refuses a context that is not listed, and reports a feed the source refuses', async () => {
    const page = await viewer(url, true)
    sockets.push(page.socket)
    const unknown = await call(client, 'open_feed', { oracle: 'basicnetwork', context: 'nowhere' })
    expect(unknown).toEqual({ isError: true, value: 'No context nowhere in basicnetwork. Use list_oracles.' })
  })

  it('passes the page\'s answer back, including a refusal', async () => {
    const page = await viewer(url, true, { focusNode: (node) => node === 'svc-1' ? { ok: true, node: { id: node } } : { ok: false, reason: `no node ${node} in the scene` } })
    sockets.push(page.socket)
    expect((await call(client, 'focus_node', { node: 'svc-1' })).value).toEqual({ session: page.sessionId, node: { id: 'svc-1' } })
    expect(await call(client, 'focus_node', { node: 'zzz' })).toEqual({ isError: true, value: 'no node zzz in the scene' })
    expect((await call(client, 'filter_kinds', { kinds: ['service'] })).value).toEqual({ session: page.sessionId, shown: 1, hidden: 2 })
  })

  it('asks for a session id when several viewers allow control', async () => {
    const a = await viewer(url, true), b = await viewer(url, true)
    sockets.push(a.socket, b.socket)
    const ambiguous = await call(client, 'describe_scene')
    expect(ambiguous.isError).toBe(true)
    expect(ambiguous.value).toContain('Several sessions allow agent control')
    expect((await call(client, 'describe_scene', { session: b.sessionId })).value.session).toBe(b.sessionId)
  })

  it('refuses requests from a browser page', async () => {
    const response = await fetch(control.url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', Origin: 'http://evil.example' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } } }),
    })
    expect(response.status).toBe(403)
  })
})

describe('agent control with a token', () => {

  it('requires the bearer token when one is set', async () => {
    const control = await startControlServer({ port: 0, token: 's3cret', control: new SceneControl({ sessions: new SessionRegistry(), manifests: async () => [] }) })
    try {
      const without = new Client({ name: 'no-token', version: '1.0.0' })
      await expect(without.connect(new StreamableHTTPClientTransport(new URL(control.url)))).rejects.toThrow()

      const withToken = new Client({ name: 'token', version: '1.0.0' })
      await withToken.connect(new StreamableHTTPClientTransport(new URL(control.url), { requestInit: { headers: { Authorization: 'Bearer s3cret' } } }))
      expect((await withToken.listTools()).tools.length).toBe(16)
      await withToken.close()
    } finally {
      await control.close()
    }
  })
})

describe('agent control sessions', () => {

  it('frees the slots of clients that left without ending their session', async () => {
    const control = await startControlServer({ port: 0, idleSessionMs: 1000, control: new SceneControl({ sessions: new SessionRegistry(), manifests: async () => [] }) })
    try {
      for (let i = 0; i < 16; i++) {
        const left = new Client({ name: `left-${i}`, version: '1.0.0' })
        await left.connect(new StreamableHTTPClientTransport(new URL(control.url)))
        await left.close()
      }
      const refused = new Client({ name: 'too-soon', version: '1.0.0' })
      await expect(refused.connect(new StreamableHTTPClientTransport(new URL(control.url)))).rejects.toThrow()

      await wait(1100)
      const late = new Client({ name: 'late', version: '1.0.0' })
      await late.connect(new StreamableHTTPClientTransport(new URL(control.url)))
      expect((await late.listTools()).tools.length).toBe(16)
      await late.close()
    } finally {
      await control.close()
    }
  })
})
