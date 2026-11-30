import { describe, it, expect, afterEach, vi } from 'vitest'
import http from 'http'
import { AddressInfo } from 'net'
import { Server } from 'socket.io'
import { io as connect, Socket as ClientSocket } from 'socket.io-client'
import initializeSocketIO from '../../transport/socket'
import SessionRegistry from '../../session/SessionRegistry'
import RoomRegistry from '../../room/RoomRegistry'
import { buildRegistry } from '../../sources'
import ModelProxy from '../ModelProxy'
import { proxyConfig } from '../config'
import { ASSISTANT_EVENTS, ModelEvent, ModelRequest } from '../../../contract/assistant'
import { logger } from '../../platform/logger'

const request: ModelRequest = { system: 'S', messages: [{ role: 'user', content: 'secret question' }], tools: [], options: { thinking: false, maxTokens: 9000 } }

// An Ollama that answers each chat with the given NDJSON lines, slowly when asked.
const fakeOllama = (lines: unknown[], delayMs: number = 0) => {
  const bodies: Array<Record<string, unknown>> = []
  const fetcher = (async (url: RequestInfo | URL, init?: RequestInit) => {
    if (String(url).endsWith('/api/show')) { return Response.json({ capabilities: ['completion', 'tools'] }) }
    bodies.push(JSON.parse(init?.body as string))
    const signal = init?.signal
    return new Response(new ReadableStream({
      async start(controller) {
        for (const line of lines) {
          if (delayMs) { await new Promise((resolve) => setTimeout(resolve, delayMs)) }
          if (signal?.aborted) { controller.error(new Error('aborted')); return }
          controller.enqueue(new TextEncoder().encode(JSON.stringify(line) + '\n'))
        }
        controller.close()
      },
    }))
  }) as typeof fetch
  return { fetcher, bodies }
}

const ANSWER = [{ message: { content: 'Hi' }, done: false }, { message: { content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 10, eval_count: 2 }]

describe('the model proxy config', () => {

  it('is off without a URL and a model, and checks what it is given', () => {
    expect(proxyConfig({})).toBeUndefined()
    expect(proxyConfig({ EVENTSGRAPH_ASSISTANT_MODEL_URL: 'http://127.0.0.1:11434/', EVENTSGRAPH_ASSISTANT_MODEL: 'gemma4:26b' })).toEqual({ url: 'http://127.0.0.1:11434', model: 'gemma4:26b', api: 'ollama', maxOutputTokens: 4000 })
    expect(() => proxyConfig({ EVENTSGRAPH_ASSISTANT_MODEL_URL: 'file:///x', EVENTSGRAPH_ASSISTANT_MODEL: 'm' })).toThrow(/http/)
    expect(() => proxyConfig({ EVENTSGRAPH_ASSISTANT_MODEL_URL: 'http://x', EVENTSGRAPH_ASSISTANT_MODEL: 'm', EVENTSGRAPH_ASSISTANT_API: 'other' })).toThrow(/ollama or openai/)
  })
})

describe('ModelProxy', () => {

  const collect = (proxy: ModelProxy, session: string, call: string) => new Promise<{ answer: unknown, events: ModelEvent[] }>((resolve) => {
    const events: ModelEvent[] = []
    const answer = proxy.start(session, { call, request }, (event) => {
      events.push(event)
      if (event.type === 'done' || event.type === 'error') { resolve({ answer, events }) }
    })
    if (!answer.ok) { resolve({ answer, events }) }
  })

  it('streams the model\'s events, caps output tokens, and logs no message text', async () => {
    const { fetcher, bodies } = fakeOllama(ANSWER)
    const info = vi.spyOn(logger, 'info')
    const proxy = new ModelProxy({ url: 'http://ollama', model: 'm', api: 'ollama', maxOutputTokens: 4000 }, { fetch: fetcher })
    const { answer, events } = await collect(proxy, 's1', 'c1')
    expect(answer).toEqual({ ok: true })
    expect(events.map((e) => e.type)).toEqual(['text', 'usage', 'done'])
    expect((bodies[0].options as Record<string, unknown>).num_predict).toBe(4000)
    await new Promise((resolve) => setTimeout(resolve, 0))
    const logged = JSON.stringify(info.mock.calls)
    info.mockRestore()
    expect(logged).toContain('assistant model call')
    expect(logged).not.toContain('secret question')
  })

  it('runs one call at a time per session, and limits calls a minute', async () => {
    const { fetcher } = fakeOllama(ANSWER, 30)
    const proxy = new ModelProxy({ url: 'http://ollama', model: 'm', api: 'ollama', maxOutputTokens: 4000 }, { fetch: fetcher, limits: { callsPerMinute: 2 } })
    const first = collect(proxy, 's1', 'c1')
    expect(proxy.start('s1', { call: 'c2', request }, () => {})).toEqual({ ok: false, reason: 'one model call at a time' })
    expect(proxy.start('s2', { call: 'c3', request }, () => {})).toEqual({ ok: true })
    await first
    await collect(proxy, 's1', 'c4')
    expect(proxy.start('s1', { call: 'c5', request }, () => {})).toEqual({ ok: false, reason: 'at most 2 model calls a minute' })
  })

  it('stops a call that is cancelled, and one whose output runs over', async () => {
    const slow = fakeOllama([...Array.from({ length: 20 }, () => ({ message: { content: 'x'.repeat(10) }, done: false })), ANSWER[1]], 10)
    const proxy = new ModelProxy({ url: 'http://ollama', model: 'm', api: 'ollama', maxOutputTokens: 4000 }, { fetch: slow.fetcher, limits: { outputChars: 50 } })
    const over = await collect(proxy, 's1', 'c1')
    expect(over.events.at(-1)).toEqual({ type: 'error', message: 'the answer went over the server\'s output limit', retryable: false })
    const cancelled = collect(proxy, 's2', 'c2')
    setTimeout(() => proxy.cancel('s2', 'c2'), 15)
    expect((await cancelled).events.at(-1)).toMatchObject({ type: 'error' })
  })
})

describe('the model proxy over the viewer protocol', () => {

  let server: http.Server
  let io: Server
  let url: string
  const sockets: ClientSocket[] = []

  const start = async (proxy: ModelProxy | undefined): Promise<void> => {
    server = http.createServer()
    io = new Server(server)
    initializeSocketIO(io, buildRegistry(), new SessionRegistry(), new RoomRegistry(), proxy)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  }

  const client = async (): Promise<ClientSocket> => {
    const socket = connect(url, { transports: ['websocket'], forceNew: true })
    await new Promise<void>((resolve) => socket.once('connect', () => resolve()))
    sockets.push(socket)
    return socket
  }

  afterEach(async () => {
    sockets.splice(0).forEach((socket) => socket.close())
    io?.close()
    await new Promise<void>((resolve) => server ? server.close(() => resolve()) : resolve())
  })

  it('says no model is offered, and refuses calls, when the proxy is off', async () => {
    await start(undefined)
    const socket = await client()
    expect(await socket.emitWithAck(ASSISTANT_EVENTS.offer, {})).toEqual({ offered: false })
    expect(await socket.emitWithAck(ASSISTANT_EVENTS.model, { call: 'c1', request })).toEqual({ ok: false, reason: 'this server offers no model' })
  })

  it('offers the operator\'s model and streams a call\'s events back for that call', async () => {
    const { fetcher } = fakeOllama(ANSWER)
    await start(new ModelProxy({ url: 'http://ollama', model: 'gemma4:26b', api: 'ollama', maxOutputTokens: 4000 }, { fetch: fetcher }))
    const socket = await client()
    expect(await socket.emitWithAck(ASSISTANT_EVENTS.offer, {})).toEqual({ offered: true, model: 'gemma4:26b', capabilities: { tools: true, thinking: false, vision: false } })
    const events: unknown[] = []
    const done = new Promise<void>((resolve) => socket.on(ASSISTANT_EVENTS.chunk, (chunk: { call: string, event: ModelEvent }) => {
      events.push(chunk)
      if (chunk.event.type === 'done') { resolve() }
    }))
    expect(await socket.emitWithAck(ASSISTANT_EVENTS.model, { call: 'c1', request })).toEqual({ ok: true })
    await done
    expect(events[0]).toEqual({ call: 'c1', event: { type: 'text', delta: 'Hi' } })
    expect(await socket.emitWithAck(ASSISTANT_EVENTS.model, { call: 'c2', request: { ...request, extra: true } })).toMatchObject({ ok: false, reason: expect.stringContaining('Invalid request') })
    expect(await socket.emitWithAck(ASSISTANT_EVENTS.model, { call: 'c3', request: { ...request, system: 'x'.repeat(500000) } })).toEqual({ ok: false, reason: 'the request is too large' })
  })
})
