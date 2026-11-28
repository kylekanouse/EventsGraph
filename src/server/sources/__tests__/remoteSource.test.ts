import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, ChildProcess } from 'child_process'
import path from 'path'
import { ManifestSchema, Message, MessageSchema } from '../../../contract'
import RemoteHttpSseOracle from '../RemoteHttpSseOracle'
import { RemoteSourceConfigSchema } from '../config'
import { SseParser } from '../sse'
import EventsGraphDataRepo from '../../lib/repos/EventsGraphDataRepo'
import { checkParams } from '../../../contract'

const EXAMPLE = path.resolve(__dirname, '../../../../examples/remote-source/server.mjs')

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const until = async (check: () => boolean, timeoutMs: number = 5000): Promise<void> => {
  const end = Date.now() + timeoutMs
  while (!check()) {
    if (Date.now() > end) { throw new Error('timed out') }
    await wait(25)
  }
}

// Reads SSE events from a feed URL until `count` arrive, then disconnects.
const readFeed = async (url: string, count: number, headers: Record<string, string> = {}): Promise<Array<{ event: string, id?: string, data: string }>> => {
  const controller = new AbortController()
  const response = await fetch(url, { headers: { Accept: 'text/event-stream', ...headers }, signal: controller.signal })
  expect(response.headers.get('content-type')).toContain('text/event-stream')
  const reader = response.body!.getReader(), decoder = new TextDecoder(), parser = new SseParser(1 << 20)
  const events: Array<{ event: string, id?: string, data: string }> = []
  while (events.length < count) {
    const { done, value } = await reader.read()
    if (done) { break }
    events.push(...parser.push(decoder.decode(value, { stream: true })))
  }
  controller.abort()
  return events.slice(0, count)
}

describe('remote source protocol: the example source', () => {

  let child: ChildProcess
  let base: string
  const logs: string[] = []

  const config = (extra: Record<string, unknown> = {}) => RemoteSourceConfigSchema.parse({
    id: 'example-remote', adapter: 'http-sse', baseUrl: base, fieldPolicy: { node: ['status', 'weight'] }, ...extra,
  })

  beforeAll(async () => {
    child = spawn(process.execPath, [EXAMPLE, '--port', '0'], { stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout!.on('data', (chunk: Buffer) => logs.push(chunk.toString()))
    await until(() => logs.some((line) => line.includes('listening on')))
    base = (logs.join('').match(/listening on (\S+)/) as RegExpMatchArray)[1]
  })

  afterAll(() => { child?.kill() })

  it('serves a manifest within the contract, and reports health', async () => {
    const manifest = await (await fetch(`${base}/eventsgraph/v2/manifest`)).json()
    expect(ManifestSchema.safeParse(manifest).success).toBe(true)
    expect(await (await fetch(`${base}/eventsgraph/v2/health`)).json()).toEqual({ ok: true })
  })

  it('answers a query with a snapshot', async () => {
    const response = await fetch(`${base}/eventsgraph/v2/contexts/inventory/query`, { method: 'POST', body: JSON.stringify({ region: 'south' }) })
    const message = MessageSchema.parse(await response.json())
    expect(message.type).toBe('snapshot')
    expect(message.type === 'snapshot' && message.graph.nodes[0].id).toBe('south-host-1')
  })

  it('streams a snapshot, then messages whose SSE event is the type and id the seq', async () => {
    const events = await readFeed(`${base}/eventsgraph/v2/contexts/topology/feed?params=${encodeURIComponent(JSON.stringify({ rate: 20 }))}`, 5)
    const messages = events.map((event) => MessageSchema.parse(JSON.parse(event.data)))
    expect(messages[0].type).toBe('snapshot')
    messages.forEach((message, i) => {
      expect(events[i].event).toBe(message.type)
      expect(events[i].id).toBe(String(message.seq))
      expect(message.seq).toBe(i + 1)
    })
  })

  it('continues the seq after Last-Event-ID, from a fresh snapshot', async () => {
    const [event] = await readFeed(`${base}/eventsgraph/v2/contexts/topology/feed`, 1, { 'Last-Event-ID': '41' })
    const message = MessageSchema.parse(JSON.parse(event.data))
    expect(message.type).toBe('snapshot')
    expect(message.seq).toBe(42)
  })

  describe('through RemoteHttpSseOracle', () => {

    it('reads the manifest under the configured id', async () => {
      const oracle = new RemoteHttpSseOracle(config({ id: 'mesh', label: 'Mesh' }))
      expect(await oracle.refresh()).toBe(true)
      expect(oracle.getManifest().oracle).toMatchObject({ id: 'mesh', label: 'Mesh' })
      expect(oracle.getContextIDs()).toEqual(['topology', 'inventory'])
      expect(oracle.getManifest().contexts.every((c) => c.contractVersion === '2')).toBe(true)
    })

    it('streams valid messages and lets only allowed attrs through', async () => {
      const oracle = new RemoteHttpSseOracle(config())
      const messages: Message[] = []
      const closedBefore = logs.join('').split('closed by the client').length
      const close = await oracle.openFeed({ collection: 'example-remote', context: 'topology', isStream: true, params: { rate: 20 } }, (m) => messages.push(m))
      await until(() => messages.length >= 6)
      close()

      messages.forEach((m) => expect(MessageSchema.safeParse(m).success).toBe(true))
      const snapshot = messages[0]
      expect(snapshot.type).toBe('snapshot')
      if (snapshot.type !== 'snapshot') { return }
      const service = snapshot.graph.nodes.find((n) => n.kind === 'service')!
      expect(Object.keys(service.attrs || {}).sort()).toEqual(['status', 'weight'])
      messages.filter((m) => m.type === 'activity').forEach((m) => expect(m.type === 'activity' && m.activity.attrs).toBeUndefined())

      const count = messages.length
      await wait(300)
      expect(messages.length).toBe(count)
      await until(() => logs.join('').split('closed by the client').length > closedBefore)
    })

    it('turns a one-shot context into a snapshot and completion', async () => {
      const oracle = new RemoteHttpSseOracle(config())
      const messages: Message[] = []
      await oracle.openFeed({ collection: 'example-remote', context: 'inventory', isStream: false, params: { region: 'north' } }, (m) => messages.push(m))
      expect(messages.map((m) => m.type)).toEqual(['snapshot', 'complete'])
    })

    it('refuses params outside the context\'s schema before calling the source', async () => {
      const oracle = new RemoteHttpSseOracle(config())
      await expect(oracle.openFeed({ collection: 'example-remote', context: 'topology', isStream: true, params: { services: 500 } }, () => {}))
        .rejects.toThrow('services is above 40')
      await expect(oracle.openFeed({ collection: 'example-remote', context: 'nowhere', isStream: true, params: {} }, () => {}))
        .rejects.toThrow('no context nowhere')
    })

    it('resumes a dropped feed from its last seq', async () => {
      let connections = 0
      const lastIds: Array<string | null> = []
      const oracle = new RemoteHttpSseOracle(config({ maxReconnects: 3 }), {
        env: {},
        fetch: async (input, init) => {
          const headers = new Headers(init?.headers)
          if (String(input).includes('/feed')) {
            connections++
            lastIds.push(headers.get('Last-Event-ID'))
            if (connections === 1) {
              const controller = new AbortController()
              setTimeout(() => controller.abort(), 400)
              init?.signal?.addEventListener('abort', () => controller.abort())
              return fetch(input, { ...init, signal: controller.signal })
            }
          }
          return fetch(input, init)
        },
      })
      const messages: Message[] = []
      const close = await oracle.openFeed({ collection: 'example-remote', context: 'topology', isStream: true, params: { rate: 20 } }, (m) => messages.push(m))
      await until(() => connections >= 2 && messages.filter((m) => m.type === 'snapshot').length >= 2, 8000)
      close()

      expect(lastIds[0]).toBeNull()
      expect(Number(lastIds[1])).toBeGreaterThan(0)
      const seqs = messages.map((m) => m.seq)
      expect(seqs).toEqual([...seqs].sort((a, b) => a - b))
      expect(new Set(seqs).size).toBe(seqs.length)
    }, 10000)

    it('reports an unreachable source instead of throwing, and leaves it out of the listing', async () => {
      const oracle = new RemoteHttpSseOracle(config({ id: 'down', baseUrl: 'http://127.0.0.1:9', timeoutMs: 1000 }))
      expect(await oracle.refresh()).toBe(false)
      expect(oracle.isAvailable()).toBe(false)
      expect(oracle.lastError).toBeTruthy()

      expect(EventsGraphDataRepo.registerRemote(oracle)).toBe(true)
      expect(EventsGraphDataRepo.getManifests().some((m) => m.oracle.id === 'down')).toBe(false)
    })

    it('registers a source under a free id only, and lists it once its manifest is read', async () => {
      expect(EventsGraphDataRepo.registerRemote(new RemoteHttpSseOracle(config({ id: 'basicnetwork' })))).toBe(false)

      const oracle = new RemoteHttpSseOracle(config({ id: 'listed' }))
      expect(EventsGraphDataRepo.registerRemote(oracle)).toBe(true)
      await EventsGraphDataRepo.refreshUnavailable(0)
      expect(EventsGraphDataRepo.getManifests().find((m) => m.oracle.id === 'listed')?.contexts).toHaveLength(2)

      const messages: Message[] = []
      await EventsGraphDataRepo.openFeed({ collection: 'listed', context: 'inventory', isStream: false, params: {} }, (m) => messages.push(m))
      expect(messages[0].type).toBe('snapshot')
    })
  })
})

describe('SseParser', () => {

  it('joins data lines, keeps the last id, skips comments, and handles CRLF and split chunks', () => {
    const parser = new SseParser(1000)
    const events = [...parser.push(': hello\r\nevent: delta\r\nid: 7\r\ndata: {"a":\r\n'), ...parser.push('data: 1}\r\n\r\ndata: x\n\n')]
    expect(events).toEqual([{ event: 'delta', id: '7', data: '{"a":\n1}' }, { event: 'message', id: '7', data: 'x' }])
  })

  it('refuses an event larger than its bound', () => {
    const parser = new SseParser(10)
    expect(() => parser.push('data: ' + 'x'.repeat(20))).toThrow('larger than 10')
  })
})

describe('checkParams', () => {

  const schema = {
    type: 'object' as const,
    properties: {
      count: { type: 'integer' as const, minimum: 1, maximum: 5, default: 2 },
      region: { type: 'string' as const, enum: ['north', 'south'] },
      tags: { type: 'array' as const, items: { type: 'string' as const } },
      live: { type: 'boolean' as const },
    },
    required: ['region'],
  }

  it('keeps named params, fills defaults and drops the rest', () => {
    expect(checkParams(schema, { region: 'north', extra: 1 })).toEqual({ ok: true, params: { count: 2, region: 'north' } })
  })

  it('refuses missing, mistyped and out-of-range values', () => {
    expect(checkParams(schema, {})).toEqual({ ok: false, reason: 'region is required' })
    expect(checkParams(schema, { region: 'west' }).ok).toBe(false)
    expect(checkParams(schema, { region: 'north', count: 2.5 }).ok).toBe(false)
    expect(checkParams(schema, { region: 'north', count: 9 }).ok).toBe(false)
    expect(checkParams(schema, { region: 'north', tags: 'a' }).ok).toBe(false)
    expect(checkParams(schema, { region: 'north', live: 'yes' }).ok).toBe(false)
  })
})
