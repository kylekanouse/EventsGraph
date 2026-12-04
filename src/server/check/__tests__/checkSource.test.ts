import { ChildProcess, spawn } from 'child_process'
import net from 'net'
import path from 'path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { checkSource, formatCheck } from '../checkSource'
import { RunIntentAnswer } from '../../../contract'
import RemoteHttpSseOracle, { RemoteDeps } from '../../sources/RemoteHttpSseOracle'
import OracleRegistry from '../../sources/OracleRegistry'
import { DEFAULT_POLICY } from '../../sources/boundary'
import { RemoteSourceConfigSchema } from '../../sources/config'
import Session from '../../session/Session'

type Routes = Record<string, unknown>

// A source that answers JSON by path; one not listed answers 404.
const fake = (routes: Routes): RemoteDeps => ({
  env: {},
  fetch: async (input) => {
    const route = new URL(String(input)).pathname.replace('/eventsgraph/v2', '')
    return route in routes ? new Response(JSON.stringify(routes[route]), { status: 200 }) : new Response('not found', { status: 404 })
  },
})

const context = (extra: Record<string, unknown> = {}) => ({
  id: 'hosts', label: 'Hosts', streamable: false, params: { type: 'object', properties: {} },
  kinds: { node: [{ kind: 'host', label: 'Host' }] },
  fields: { node: [{ key: 'load', label: 'Load', type: 'number', role: 'magnitude' }] },
  ...extra,
})

const manifest = (ctx = context()) => ({ contractVersion: '8', oracle: { id: 'fixture', label: 'Fixture' }, contexts: [ctx] })

const snapshot = (nodes: unknown[], links: unknown[] = []) => ({ type: 'snapshot', graph: { nodes, links } })

const run = (routes: Routes) => checkSource({ baseUrl: 'http://source.test', seconds: 1, readTimeoutMs: 1000, deps: fake(routes) })

describe('checkSource against broken sources', () => {

  it('passes a source that keeps the contract, and runs its reads on an entity they apply to', async () => {
    const check = await run({
      '/manifest': manifest(context({ intents: [{ intent: 'describe', label: 'Describe', on: 'host', effect: 'read', result: 'details' }] })),
      '/contexts/hosts/query': snapshot([{ id: 'h1', kind: 'host', attrs: { load: 3 } }]),
      '/contexts/hosts/actions/describe': { type: 'details', details: { sections: [{ title: 'Load', fields: [{ label: 'Now', value: 3 }] }] } },
    })
    expect(check).toMatchObject({ reachable: true, version: '8', exit: 0, contexts: [{ context: 'hosts', opened: true, accepted: 1, refused: 0, ended: 'complete' }], reads: [{ intent: 'describe', target: 'node', outcome: 'ok', result: 'details' }] })
    expect(formatCheck(check).split('\n').at(-1)).toBe('conforms')
  })

  it('exits 2 when the manifest cannot be fetched', async () => {
    const check = await run({})
    expect(check).toMatchObject({ reachable: false, exit: 2, problems: ['manifest answered 404'] })
    expect(formatCheck(check)).toContain('unreachable: manifest answered 404')
  })

  it('refuses a manifest outside the contract, naming the rule', async () => {
    const check = await run({ '/manifest': { ...manifest(), contexts: [{ ...context(), actions: [{ id: 'restart', label: 'Restart', target: 'node', effect: 'read' }] }] } })
    expect(check.exit).toBe(1)
    expect(check.problems[0]).toContain('contract 8 declares intents, not actions')
  })

  it('refuses a payload outside the contract, with the boundary\'s reason', async () => {
    const check = await run({ '/manifest': manifest(), '/contexts/hosts/query': snapshot([{ id: 'h1', kind: 'host', attrs: { load: 'high' }, colour: 'red' }]) })
    expect(check.exit).toBe(1)
    expect(check.contexts[0]).toMatchObject({ refused: 1, ended: 'error' })
    expect(check.contexts[0].reasons.join(' ')).toMatch(/colour/)
  })

  it('refuses a snapshot that breaks the graph rules', async () => {
    const check = await run({ '/manifest': manifest(), '/contexts/hosts/query': snapshot([{ id: 'h1', kind: 'host' }], [{ source: 'h1', target: 'h9' }]) })
    expect(check.exit).toBe(1)
    expect(check.contexts[0].reasons).toContain('graph rules: link h1→h9: unknown target node h9')
  })

  it('refuses a read that answers another type than it declares, and skips one it cannot run', async () => {
    const check = await run({
      '/manifest': manifest(context({ intents: [
        { intent: 'describe', label: 'Describe', on: 'host', effect: 'read', result: 'details' },
        { intent: 'trace', label: 'Trace', target: 'link', effect: 'read', result: 'message' },
        { intent: 'search', label: 'Search', target: 'scene', effect: 'read', result: 'message', params: { type: 'object', properties: { terms: { type: 'string' } }, required: ['terms'] } },
      ] })),
      '/contexts/hosts/query': snapshot([{ id: 'h1', kind: 'host' }]),
      '/contexts/hosts/actions/describe': { type: 'message', text: 'fine' },
    })
    expect(check.exit).toBe(1)
    expect(check.reads).toEqual([
      { context: 'hosts', intent: 'describe', target: 'node', outcome: 'refused', reason: 'describe should answer details, not message' },
      { context: 'hosts', intent: 'trace', target: 'link', outcome: 'skipped', reason: 'no link it applies to arrived' },
      { context: 'hosts', intent: 'search', target: 'scene', outcome: 'skipped', reason: 'no default for terms' },
    ])
  })

  it('skips a context its defaults cannot open, without failing', async () => {
    const check = await run({ '/manifest': manifest(context({ params: { type: 'object', properties: { region: { type: 'string' } }, required: ['region'] } })) })
    expect(check).toMatchObject({ exit: 0, contexts: [{ opened: false, skipped: 'not opened with its defaults: region is required' }] })
  })
})

const freePort = (): Promise<number> => new Promise((resolve, reject) => {
  const server = net.createServer()
  server.listen(0, '127.0.0.1', () => {
    const { port } = server.address() as net.AddressInfo
    server.close(() => resolve(port))
  })
  server.on('error', reject)
})

describe('checkSource against the example remote source', () => {

  let child: ChildProcess
  let port: number

  beforeAll(async () => {
    port = await freePort()
    child = spawn(process.execPath, [path.resolve(__dirname, '../../../../examples/remote-source/server.mjs'), '--port', String(port)], { stdio: 'pipe', env: Object.fromEntries(Object.entries(process.env).filter(([name]) => name !== 'EXAMPLE_REMOTE_TOKEN')) })
    await new Promise<void>((resolve, reject) => {
      const deadline = setTimeout(() => reject(new Error('the example source did not start')), 5000)
      const poll = (): void => { void fetch(`http://127.0.0.1:${port}/eventsgraph/v2/health`).then(() => { clearTimeout(deadline); resolve() }, () => setTimeout(poll, 50)) }
      poll()
    })
  })

  afterAll(() => { child?.kill() })

  it('conforms: both contexts open, both reads answer what they declare, and its write is never run', async () => {
    const check = await checkSource({ baseUrl: `http://127.0.0.1:${port}`, seconds: 1 })
    expect(check.exit).toBe(0)
    expect(check.version).toBe('9')
    expect(check.contexts.map((c) => [c.context, c.opened, c.refused])).toEqual([['topology', true, 0], ['inventory', true, 0]])
    expect(check.reads.map((r) => [r.intent, r.outcome, r.result ?? r.reason])).toEqual([['describe', 'ok', 'details'], ['expand', 'ok', 'delta'], ['acknowledge', 'skipped', 'only reads are run']])
  }, 15000)

  it('runs its write once per agreement, and answers a retried Idempotency-Key without acting again', async () => {
    const baseUrl = `http://127.0.0.1:${port}`
    const adapter = new RemoteHttpSseOracle(RemoteSourceConfigSchema.parse({ id: 'example', adapter: 'http-sse', baseUrl, actions: { allow: [], allowWrite: ['acknowledge'] } }), { fetch: (input, init) => fetch(input, init), env: {} })
    await adapter.refresh()
    const registry = new OracleRegistry()
    registry.register(adapter, { ...DEFAULT_POLICY, actions: { allow: [], write: [], allowWrite: ['acknowledge'] } })
    const session = new Session('s')
    const sub = await session.open({ oracle: 'example', context: 'topology', params: { services: 3, rate: 0.2 } }, registry)
    await new Promise((resolve) => setTimeout(resolve, 300))
    const asked = await new Promise<RunIntentAnswer>((resolve) => { void session.runIntent({ feed: sub?.feed as string, intent: 'acknowledge', target: { node: 'svc-1' }, params: { minutes: 15 } }, registry, resolve) })
    expect(asked).toMatchObject({ ok: true, result: { type: 'confirm', text: 'Acknowledge the alerts on Service 1 for 15 minutes?' } })
    const token = asked.ok && asked.result.type === 'confirm' ? asked.result.token : ''
    const confirm = () => new Promise<RunIntentAnswer>((resolve) => { void session.confirmIntent(token, resolve) })
    const first = await confirm()
    expect(first).toMatchObject({ ok: true, result: { type: 'message', text: expect.stringMatching(/^Acknowledged the alerts on svc-1 for 15 minutes \(acknowledgement \d+\)\.$/) } })
    expect(await confirm()).toEqual({ ok: false, reason: 'no write is waiting for that confirmation' })
    session.closeAll()

    const post = (key: string) => fetch(`${baseUrl}/eventsgraph/v2/contexts/topology/actions/acknowledge`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': key }, body: JSON.stringify({ target: { node: 'svc-2' }, params: {} }) }).then((r) => r.json())
    const once = await post('retry-1')
    expect(await post('retry-1')).toEqual(once)
    expect(await post('retry-2')).not.toEqual(once)
  }, 15000)
})
