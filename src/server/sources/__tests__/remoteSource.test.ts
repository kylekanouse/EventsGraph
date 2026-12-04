import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, ChildProcess } from 'child_process'
import path from 'path'
import { ActionResultSchema, OpenFeedRequest, SourceMessageSchema, Payload, PayloadSchema, checkParams, SourceManifestSchema } from '../../../contract'
import RemoteHttpSseOracle, { RemoteDeps } from '../RemoteHttpSseOracle'
import { RemoteSourceConfigSchema } from '../config'
import { SseParser } from '../sse'
import OracleRegistry from '../OracleRegistry'
import { buildRegistry, policyFor } from '..'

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

  it('answers its declared actions within the contract', async () => {
    const manifest = SourceManifestSchema.parse(await (await fetch(`${base}/eventsgraph/v2/manifest`)).json())
    expect(manifest.contexts.find((c) => c.id === 'topology')?.intents?.map((i) => i.intent)).toEqual(['describe', 'expand', 'acknowledge', 'dashboard'])
    const post = async (action: string) => ActionResultSchema.parse(await (await fetch(`${base}/eventsgraph/v2/contexts/topology/actions/${action}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ target: { node: 'svc-1' }, params: {} }),
    })).json())
    expect((await post('describe')).type).toBe('details')
    const expanded = await post('expand')
    expect(expanded.type === 'delta' && expanded.delta.upsertLinks?.every((l) => l.source === 'svc-1')).toBe(true)
    expect(await post('acknowledge')).toMatchObject({ type: 'message', text: expect.stringContaining('for 30 minutes') })
    expect((await fetch(`${base}/eventsgraph/v2/contexts/topology/actions/toString`, { method: 'POST', body: '{"target":{"node":"a"}}' })).status).toBe(404)
  })

  it('serves a manifest within the contract, and reports health', async () => {
    const manifest = await (await fetch(`${base}/eventsgraph/v2/manifest`)).json()
    expect(SourceManifestSchema.safeParse(manifest).success).toBe(true)
    expect(manifest.contexts.some((context: object) => 'encoding' in context)).toBe(false)
    expect(await (await fetch(`${base}/eventsgraph/v2/health`)).json()).toEqual({ ok: true })
  })

  it('answers a query with a snapshot', async () => {
    const response = await fetch(`${base}/eventsgraph/v2/contexts/inventory/query`, { method: 'POST', body: JSON.stringify({ region: 'south' }) })
    const message = SourceMessageSchema.parse(await response.json())
    expect(message.type).toBe('snapshot')
    expect(message.type === 'snapshot' && message.graph.nodes[0].id).toBe('south-host-1')
  })

  it('streams a snapshot, then messages whose SSE event is the type and id the seq', async () => {
    const events = await readFeed(`${base}/eventsgraph/v2/contexts/topology/feed?params=${encodeURIComponent(JSON.stringify({ rate: 20 }))}`, 5)
    const messages = events.map((event) => SourceMessageSchema.parse(JSON.parse(event.data)))
    expect(messages[0].type).toBe('snapshot')
    messages.forEach((message, i) => {
      expect(events[i].event).toBe(message.type)
      expect(events[i].id).toBe(String(message.seq))
      expect(message.seq).toBe(i + 1)
    })
  })

  it('continues the seq after Last-Event-ID, from a fresh snapshot', async () => {
    const [event] = await readFeed(`${base}/eventsgraph/v2/contexts/topology/feed`, 1, { 'Last-Event-ID': '41' })
    const message = SourceMessageSchema.parse(JSON.parse(event.data))
    expect(message.type).toBe('snapshot')
    expect(message.seq).toBe(42)
  })

  describe('through RemoteHttpSseOracle and the registry', () => {

    const through = (extra: Record<string, unknown> = {}, deps?: RemoteDeps) => {
      const oracle = new RemoteHttpSseOracle(config(extra), deps)
      const registry = new OracleRegistry()
      registry.register(oracle, policyFor(oracle.config))
      const open = (request: Omit<OpenFeedRequest, 'oracle'>, sink: (p: Payload) => void) => registry.open({ ...request, oracle: oracle.id }, sink)
      return { oracle, registry, open }
    }

    it('reads the manifest under the configured id', async () => {
      const { oracle } = through({ id: 'mesh', label: 'Mesh' })
      expect(await oracle.refresh()).toBe(true)
      expect(oracle.manifest()?.oracle).toMatchObject({ id: 'mesh', label: 'Mesh' })
      expect(oracle.manifest()?.contexts.map((c) => c.id)).toEqual(['topology', 'inventory'])
    })

    it('streams valid payloads and lets only allowed attrs through', async () => {
      const { open } = through()
      const payloads: Payload[] = []
      const closedBefore = logs.join('').split('closed by the client').length
      const close = await open({ context: 'topology', params: { rate: 20 } }, (p) => payloads.push(p))
      await until(() => payloads.length >= 6)
      close()

      payloads.forEach((p) => expect(PayloadSchema.safeParse(p).success).toBe(true))
      const snapshot = payloads[0]
      expect(snapshot.type).toBe('snapshot')
      if (snapshot.type !== 'snapshot') { return }
      const service = snapshot.graph.nodes.find((n) => n.kind === 'service')!
      expect(Object.keys(service.attrs || {}).sort()).toEqual(['status', 'weight'])
      payloads.filter((p) => p.type === 'activity').forEach((p) => expect(p.type === 'activity' && p.activity.attrs).toBeUndefined())

      const count = payloads.length
      await wait(300)
      expect(payloads.length).toBe(count)
      await until(() => logs.join('').split('closed by the client').length > closedBefore)
    })

    it('turns a one-shot context into a snapshot and completion', async () => {
      const { open } = through()
      const payloads: Payload[] = []
      await open({ context: 'inventory', params: { region: 'north' } }, (p) => payloads.push(p))
      expect(payloads.map((p) => p.type)).toEqual(['snapshot', 'complete'])
    })

    it('refuses params outside the context\'s schema before calling the source', async () => {
      const { open } = through()
      await expect(open({ context: 'topology', params: { services: 500 } }, () => {})).rejects.toThrow('services is above 40')
      await expect(open({ context: 'nowhere', params: {} }, () => {})).rejects.toThrow('has no context nowhere')
    })

    it('resumes a dropped feed from its cursor without repeating an activity', async () => {
      let connections = 0
      const lastIds: Array<string | null> = []
      const { open } = through({ maxReconnects: 3 }, {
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
      const payloads: Payload[] = []
      const close = await open({ context: 'topology', params: { rate: 20 } }, (p) => payloads.push(p))
      await until(() => connections >= 2 && payloads.filter((p) => p.type === 'snapshot').length >= 2, 8000)
      close()

      expect(lastIds[0]).toBeNull()
      expect(Number(lastIds[1])).toBeGreaterThan(0)
      const ids = payloads.flatMap((p) => p.type === 'activity' ? [p.activity.id] : [])
      expect(new Set(ids).size).toBe(ids.length)
    }, 10000)

    it('reports an unreachable source instead of throwing, and leaves it out of the listing', async () => {
      const { oracle, registry } = through({ id: 'down', baseUrl: 'http://127.0.0.1:9', timeoutMs: 1000 })
      expect(await oracle.refresh()).toBe(false)
      expect(oracle.manifest()).toBeUndefined()
      expect(oracle.lastError).toBeTruthy()
      expect(registry.listManifests().some((m) => m.oracle.id === 'down')).toBe(false)
    })

    it('registers a source under a free id only, and lists it once its manifest is read', async () => {
      const registry = buildRegistry()
      expect(registry.register(new RemoteHttpSseOracle(config({ id: 'basicnetwork' })))).toBe(false)

      const oracle = new RemoteHttpSseOracle(config({ id: 'listed' }))
      expect(registry.register(oracle, policyFor(oracle.config))).toBe(true)
      await registry.refreshUnavailable(0)
      expect(registry.listManifests().find((m) => m.oracle.id === 'listed')?.contexts).toHaveLength(2)

      const payloads: Payload[] = []
      await registry.open({ oracle: 'listed', context: 'inventory', params: {} }, (p) => payloads.push(p))
      expect(payloads[0].type).toBe('snapshot')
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
    expect(checkParams(schema, {})).toEqual({ ok: false, reason: 'region is required', param: 'region' })
    expect(checkParams(schema, { region: 'west' }).ok).toBe(false)
    expect(checkParams(schema, { region: 'north', count: 2.5 }).ok).toBe(false)
    expect(checkParams(schema, { region: 'north', count: 9 }).ok).toBe(false)
    expect(checkParams(schema, { region: 'north', tags: 'a' }).ok).toBe(false)
    expect(checkParams(schema, { region: 'north', live: 'yes' }).ok).toBe(false)
  })
})
