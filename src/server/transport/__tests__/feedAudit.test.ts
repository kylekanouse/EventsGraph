import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest'
import http from 'http'
import { AddressInfo } from 'net'
import { Server } from 'socket.io'
import { io as connect, Socket as ClientSocket } from 'socket.io-client'
import { SourceManifest } from '../../../contract'
import { logger } from '../../platform/logger'
import { DEFAULT_POLICY } from '../../sources/boundary'
import { OracleAdapter } from '../../sources/OracleAdapter'
import OracleRegistry from '../../sources/OracleRegistry'
import initializeSocketIO from '../socket'

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

// Every piece of graph text and every parameter value carries this mark; no log line may.
const MARK = 'zz-graph-text'

// On contract 7, so its actions arrive as intents through the port.
const manifest: SourceManifest = {
  contractVersion: '7',
  oracle: { id: 'labelled', label: 'Labelled' },
  contexts: [{
    id: 'live',
    label: 'Live',
    streamable: true,
    params: { type: 'object', properties: { q: { type: 'string', maxLength: 100 } } },
    fields: { node: ['note'], activity: ['note'] },
    actions: [
      { id: 'describe', label: 'Describe', target: 'node', effect: 'read', result: 'details' },
      { id: 'expand', label: 'Expand', target: 'node', effect: 'read', result: 'delta' },
    ],
  }],
}

const adapter: OracleAdapter = {
  id: 'labelled',
  manifest: () => manifest,
  open: (_context, _params, sink) => {
    sink({
      type: 'snapshot',
      graph: {
        nodes: [{ id: 'a', label: `${MARK} a`, desc: `${MARK} desc`, attrs: { note: `${MARK} attr` } }, { id: 'b', label: `${MARK} b` }],
        links: [{ source: 'a', target: 'b', label: `${MARK} link` }],
      },
      activities: [{ id: 'x0', at: '2026-12-01T00:00:00Z', kind: 'ping', node: 'a', label: `${MARK} backlog` }],
    })
    sink({ type: 'activity', activity: { id: 'x1', at: '2026-12-01T00:00:01Z', kind: 'ping', source: 'a', target: 'b', label: `${MARK} act`, attrs: { note: `${MARK} attr` } } })
    sink({ type: 'delta', delta: { upsertNodes: [{ id: 'c', label: `${MARK} c` }], upsertLinks: [{ source: 'c', target: 'ghost', label: `${MARK} bad` }] } })
    return () => {}
  },
  run: async (_context, intent) => intent.intent === 'describe'
    ? { type: 'details', details: { sections: [{ title: `${MARK} title`, fields: [{ label: 'note', value: `${MARK} value` }] }] } }
    : { type: 'delta', delta: { upsertNodes: [{ id: 'd', label: `${MARK} d` }] } },
}

type Answer = { ok: true, feed: string } | { ok: false, reason: string }

describe('feed audit lines and the server log', () => {

  let server: http.Server
  let io: Server
  let url: string
  const lines: unknown[][] = []
  const spies: Array<ReturnType<typeof vi.spyOn>> = []

  beforeAll(async () => {
    const levels = ['trace', 'debug', 'info', 'warn', 'error', 'fatal'] as const
    levels.forEach((level) => spies.push(vi.spyOn(logger, level).mockImplementation(((...args: unknown[]) => { lines.push(args) }) as never)))
    const registry = new OracleRegistry()
    registry.register(adapter, DEFAULT_POLICY)
    server = http.createServer()
    io = new Server(server)
    initializeSocketIO(io, registry)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`

    const socket: ClientSocket = connect(url, { transports: ['websocket'], forceNew: true })
    await new Promise<void>((resolve) => socket.once('connect', () => resolve()))
    const opened: Answer = await socket.emitWithAck('openFeed', { oracle: 'labelled', context: 'live', params: { q: `${MARK} param` } })
    if (!opened.ok) { throw new Error(opened.reason) }
    await wait(100)
    await socket.emitWithAck('runIntent', { feed: opened.feed, intent: 'describe', target: { node: 'a' }, params: {} })
    await socket.emitWithAck('runIntent', { feed: opened.feed, intent: 'expand', target: { node: 'a' }, params: {} })
    await socket.emitWithAck('openFeed', { oracle: 'labelled', context: 'nowhere', params: { q: `${MARK} param` } })
    await socket.emitWithAck('closeFeed', { feed: opened.feed })
    socket.close()
    await wait(100)
  })

  afterAll(async () => {
    spies.forEach((spy) => spy.mockRestore())
    io.close()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  const audits = (): Array<Record<string, unknown>> => lines.map(([fields]) => fields as Record<string, unknown>).filter((fields) => fields?.audit === 'feed')

  it('audits each feed opened, refused and ended, with parameter keys but not values', () => {
    expect(audits().map((line) => line.outcome)).toEqual(['opened', 'refused', 'closed'])
    const [opened, refused, closed] = audits()
    expect(opened).toMatchObject({ oracle: 'labelled', context: 'live', paramKeys: ['q'] })
    expect(refused).toMatchObject({ context: 'nowhere', paramKeys: ['q'], reason: 'labelled has no context nowhere' })
    expect(closed).toMatchObject({ feed: opened.feed, oracle: 'labelled', context: 'live' })
    expect(typeof closed.ms).toBe('number')
  })

  it('writes no graph text and no parameter value to any log line', () => {
    expect(lines.some((args) => args.includes('Session: a feed message was rejected'))).toBe(true)
    const leaked = lines.filter((args) => JSON.stringify(args).includes(MARK))
    expect(leaked).toEqual([])
  })
})
