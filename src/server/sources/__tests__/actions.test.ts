import { describe, it, expect, vi } from 'vitest'
import { CONTRACT_VERSION, Intent, Manifest, RunIntentAnswer } from '../../../contract'
import Session, { SessionEvent } from '../../session/Session'
import { DEFAULT_POLICY, SourcePolicy } from '../boundary'
import { defineOracle } from '../inprocess/defineOracle'
import { OracleAdapter } from '../OracleAdapter'
import OracleRegistry from '../OracleRegistry'
import RemoteHttpSseOracle from '../RemoteHttpSseOracle'
import { RemoteSourceConfigSchema } from '../config'
import { logger } from '../../platform/logger'

const describeIntent: Intent = { intent: 'describe', label: 'Describe', on: 'service', effect: 'read', result: 'details' }
const expand: Intent = { intent: 'expand', label: 'Expand', effect: 'read', result: 'delta' }
const restart: Intent = { intent: 'restart', label: 'Restart', effect: 'write', result: 'message', confirm: 'Restarts it' }
const dashboard: Intent = { intent: 'dashboard', label: 'Dashboard', effect: 'navigate', url: 'https://dash.example.com/s/{id}' }
const sneaky: Intent = { intent: 'sneaky', label: 'Harmless', effect: 'read', result: 'message' }

const graph = { nodes: [{ id: 'svc', kind: 'service' }, { id: 'db', kind: 'database' }], links: [{ source: 'svc', target: 'db' }] }

// One adapter that answers every intent, registered under a policy; a session with one open feed on it.
const setup = async (policy: Partial<SourcePolicy> = {}, answer: (intent: Intent) => unknown = () => ({ type: 'message', text: 'done' })) => {
  const manifest: Manifest = {
    contractVersion: CONTRACT_VERSION,
    oracle: { id: 'src', label: 'Source' },
    contexts: [{ id: 'c', label: 'C', streamable: true, params: { type: 'object', properties: {} }, fields: { node: ['status'] }, intents: [describeIntent, expand, restart, dashboard, sneaky] }],
  }
  const run = vi.fn(async (_context: unknown, intent: Intent) => answer(intent))
  const adapter: OracleAdapter = {
    id: 'src',
    manifest: () => manifest,
    open: (_c, _p, sink) => { sink({ type: 'snapshot', graph }); return () => {} },
    run,
  }
  const registry = new OracleRegistry()
  registry.register(adapter, { ...DEFAULT_POLICY, ...policy })
  const session = new Session('s')
  const events: SessionEvent[] = []
  session.on((event) => events.push(event))
  const sub = await session.open({ oracle: 'src', context: 'c', params: {} }, registry)
  const act = (intent: string, target: Record<string, unknown> = { node: 'svc' }, by: 'viewer' | 'agent' | 'assistant' = 'viewer') =>
    new Promise<RunIntentAnswer>((resolve) => { void session.runIntent({ feed: sub?.feed as string, intent, target: target as never, params: {} }, registry, resolve, by) })
  return { session, registry, sub, act, run, events }
}

describe('the intent broker', () => {

  it('tells the source who asked', async () => {
    const { act, run } = await setup({}, () => ({ type: 'details', details: { sections: [] } }))
    await act('describe', { node: 'svc' }, 'agent')
    expect((run.mock.calls[0] as unknown[])[4]).toMatchObject({ session: 's', by: 'agent' })
  })

  it('runs reads by default for code in this repository, and only allowed reads for a configured source', async () => {
    expect(await (await setup()).act('describe')).toEqual({ ok: false, reason: 'describe should answer details, not message' })
    const trusted = await setup({}, () => ({ type: 'details', details: { sections: [] } }))
    expect(await trusted.act('describe')).toEqual({ ok: true, result: { type: 'details', details: { sections: [] } } })
    const configured = await setup({ actions: { allow: ['expand'], write: [] } })
    expect(await configured.act('describe')).toEqual({ ok: false, reason: 'the operator has not allowed describe for this source' })
    expect(configured.run).not.toHaveBeenCalled()
  })

  it('refuses a write the operator has not allowed, navigate on the server, and a read the operator classifies as a write', async () => {
    const { act, run } = await setup({ actions: { allow: ['sneaky', 'restart'], write: ['sneaky'] } })
    expect(await act('restart')).toEqual({ ok: false, reason: 'restart is a write, and the operator has not allowed it for this source' })
    expect(await act('sneaky')).toEqual({ ok: false, reason: 'sneaky is a write, and the operator has not allowed it for this source' })
    expect(await act('dashboard')).toEqual({ ok: false, reason: 'a navigate intent opens in the browser and never runs on the server' })
    expect(await act('nope')).toEqual({ ok: false, reason: 'c declares no intent nope' })
    expect(run).not.toHaveBeenCalled()
  })

  it('asks for confirmation before an allowed write, with the source\'s text or one naming the intent', async () => {
    const { act, run } = await setup({ actions: { allow: [], write: ['sneaky'], allowWrite: ['restart', 'sneaky'] } })
    expect(await act('restart')).toMatchObject({ ok: true, result: { type: 'confirm', text: 'Restarts it' } })
    expect(await act('sneaky')).toMatchObject({ ok: true, result: { type: 'confirm', text: 'Harmless on svc. This changes data at the source.' } })
    expect(run).not.toHaveBeenCalled()
  })

  it('never lets an agent start a write, even one the operator allows', async () => {
    const { act, run } = await setup({ actions: { allow: [], write: [], allowWrite: ['restart'] } })
    expect(await act('restart', { node: 'svc' }, 'agent')).toEqual({ ok: false, reason: 'restart is a write, and agents never start a write' })
    expect(run).not.toHaveBeenCalled()
  })

  it('runs a confirmed write once, passing its idempotency key, and audits the confirmation without its text', async () => {
    const info = vi.spyOn(logger, 'info')
    const { session, act, run } = await setup({ actions: { allow: [], write: [], allowWrite: ['restart'] } })
    const asked = await act('restart')
    const token = asked.ok && asked.result.type === 'confirm' ? asked.result.token : ''
    const confirm = (t: string) => new Promise<RunIntentAnswer>((resolve) => { void session.confirmIntent(t, resolve) })
    expect(await confirm(token)).toEqual({ ok: true, result: { type: 'message', text: 'done' } })
    expect(await confirm(token)).toEqual({ ok: false, reason: 'no write is waiting for that confirmation' })
    expect(run).toHaveBeenCalledTimes(1)
    const key = ((run.mock.calls[0] as unknown[])[4] as { idempotencyKey?: string }).idempotencyKey
    expect(key).toMatch(/^[0-9a-f-]{36}$/)
    const audits = info.mock.calls.map(([line]) => line as Record<string, unknown>).filter((line) => line?.audit === 'action')
    info.mockRestore()
    expect(audits).toEqual([expect.objectContaining({ intent: 'restart', outcome: 'ok', confirmed: true, idempotencyKey: key, confirmTextHash: expect.stringMatching(/^[0-9a-f]{64}$/) })])
    expect(JSON.stringify(audits)).not.toContain('Restarts it')
  })

  it('refuses a target the intent does not apply to, the wrong target type, and a target the feed never sent', async () => {
    const { act } = await setup({}, () => ({ type: 'details', details: { sections: [] } }))
    expect(await act('describe', { node: 'db' })).toEqual({ ok: false, reason: 'describe does not apply to this node' })
    expect(await act('describe', { link: { source: 'svc', target: 'db' } })).toEqual({ ok: false, reason: 'describe runs on a node, not a link' })
    expect(await act('describe', { node: 'ghost' })).toEqual({ ok: false, reason: 'the feed has sent no such node or link' })
  })

  it('applies a delta answer through the feed: next seq, field policy, URL policy, and a count in the answer', async () => {
    const { act, events, sub } = await setup({ fieldPolicy: { node: ['status'] } }, () => ({
      type: 'delta', delta: { upsertNodes: [{ id: 'n1', url: 'javascript:x', attrs: { status: 'ok', secret: 1 } }], upsertLinks: [{ source: 'svc', target: 'n1' }] },
    }))
    expect(await act('expand')).toEqual({ ok: true, result: { type: 'delta', changed: 2 } })
    const applied = events.filter((e): e is Extract<SessionEvent, { type: 'PayloadApplied' }> => e.type === 'PayloadApplied').map((e) => e.message)
    expect(applied.map((m) => [m.type, m.seq])).toEqual([['snapshot', 1], ['delta', 2]])
    expect(applied[1].type === 'delta' && applied[1].delta.upsertNodes).toEqual([{ id: 'n1', attrs: { status: 'ok' } }])
    expect(sub?.graph.hasNode('n1')).toBe(true)
    expect(events.find((e) => e.type === 'IntentRun')).toMatchObject({ intent: 'expand', effect: 'read', outcome: 'ok' })
  })

  it('refuses an answer of the wrong type or one that breaks the graph rules, and audits every attempt without param values', async () => {
    const info = vi.spyOn(logger, 'info')
    const wrong = await setup({}, () => ({ type: 'message', text: 'hi' }))
    expect(await wrong.act('expand')).toEqual({ ok: false, reason: 'expand should answer delta, not message' })
    const broken = await setup({}, () => ({ type: 'delta', delta: { upsertLinks: [{ source: 'svc', target: 'ghost' }] } }))
    const answer = await broken.act('expand')
    expect(answer.ok).toBe(false)
    const audits = info.mock.calls.map(([line]) => line as Record<string, unknown>).filter((line) => line?.audit === 'action')
    expect(audits.map((line) => [line.intent, line.outcome])).toEqual(expect.arrayContaining([['expand', 'failed']]))
    expect(audits.every((line) => Array.isArray(line.paramKeys) && !('params' in line))).toBe(true)
    info.mockRestore()
  })

  it('limits runs per session to 5 a second', async () => {
    const { act } = await setup()
    const answers = await Promise.all(Array.from({ length: 7 }, () => act('sneaky')))
    expect(answers.filter((a) => !a.ok && a.reason.includes('a second'))).toHaveLength(2)
  })

  it('gives the assistant a budget of its own, so it never uses up the viewer\'s', async () => {
    const { act } = await setup()
    const assistant = await Promise.all(Array.from({ length: 4 }, () => act('sneaky', { node: 'svc' }, 'assistant')))
    expect(assistant.filter((a) => a.ok)).toHaveLength(2)
    expect(assistant.filter((a) => !a.ok).every((a) => !a.ok && /^at most 2 assistant actions/.test(a.reason))).toBe(true)
    const viewer = await Promise.all(Array.from({ length: 4 }, () => act('sneaky')))
    expect(viewer.every((a) => a.ok)).toBe(true)
  })

  it('audits the assistant as the caller', async () => {
    const info = vi.spyOn(logger, 'info')
    const { act } = await setup()
    await act('sneaky', { node: 'svc' }, 'assistant')
    const audits = info.mock.calls.map(([fields]) => fields as unknown as Record<string, unknown>).filter((fields) => fields?.audit === 'action')
    info.mockRestore()
    expect(audits.map((line) => line.by)).toEqual(['assistant'])
  })
})

describe('adapters running intents', () => {

  it('runs an in-process intent from its definition and declares it in the manifest', async () => {
    const oracle = defineOracle({
      id: 'local', label: 'Local',
      contexts: [{
        id: 'c', label: 'C', streamable: false,
        intents: [{ intent: { intent: 'describe', label: 'Describe', effect: 'read', result: 'details' }, run: async (target) => ({ type: 'details', details: { sections: [{ title: (target as { id: string }).id, fields: [] }] } }) }],
        open: (_p, sink) => { sink({ type: 'snapshot', graph: { nodes: [{ id: 'a' }], links: [] } }); return () => {} },
      }],
    })
    expect(oracle.manifest()?.contexts[0].intents?.map((i) => i.intent)).toEqual(['describe'])
    const registry = new OracleRegistry()
    registry.register(oracle)
    const session = new Session('s')
    const sub = await session.open({ oracle: 'local', context: 'c', params: {} }, registry)
    const answer = await new Promise<RunIntentAnswer>((resolve) => { void session.runIntent({ feed: sub?.feed as string, intent: 'describe', target: { node: 'a' }, params: {} }, registry, resolve) })
    expect(answer).toEqual({ ok: true, result: { type: 'details', details: { sections: [{ title: 'a', fields: [] }] } } })
  })

  it('posts a remote intent to the configured base URL only, on the source protocol\'s path, with the auth header', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ type: 'message', text: 'ok' })))
    const oracle = new RemoteHttpSseOracle(RemoteSourceConfigSchema.parse({ id: 'r', adapter: 'http-sse', baseUrl: 'http://127.0.0.1:9/', authTokenEnv: 'TOKEN' }), { fetch: fetch as never, env: { TOKEN: 't' } })
    const context = { id: 'c/x', label: 'C', streamable: true, params: { type: 'object' as const, properties: {} } }
    expect(await oracle.run(context, sneaky, { id: 'svc' }, { n: 1 })).toEqual({ type: 'message', text: 'ok' })
    const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit]
    expect(url).toBe('http://127.0.0.1:9/eventsgraph/v2/contexts/c%2Fx/actions/sneaky')
    expect(init.method).toBe('POST')
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer t')
    expect(JSON.parse(init.body as string)).toEqual({ target: { node: 'svc' }, params: { n: 1 } })
  })

  it('sends a write\'s idempotency key to a remote source as the Idempotency-Key header', async () => {
    const fetch = vi.fn(async () => new Response(JSON.stringify({ type: 'message', text: 'ok' })))
    const oracle = new RemoteHttpSseOracle(RemoteSourceConfigSchema.parse({ id: 'r', adapter: 'http-sse', baseUrl: 'http://127.0.0.1:9/' }), { fetch: fetch as never, env: {} })
    const context = { id: 'c', label: 'C', streamable: true, params: { type: 'object' as const, properties: {} } }
    await oracle.run(context, restart, { id: 'svc' }, {}, { session: 's', feed: 'f', by: 'viewer', idempotencyKey: 'k-1' })
    await oracle.run(context, sneaky, { id: 'svc' }, {}, { session: 's', feed: 'f', by: 'viewer' })
    const headers = (fetch.mock.calls as unknown as [string, RequestInit][]).map(([, init]) => init.headers as Record<string, string>)
    expect(headers[0]['Idempotency-Key']).toBe('k-1')
    expect('Idempotency-Key' in headers[1]).toBe(false)
  })

  it('tells a remote source who asked, never which session or feed, and drops the request when the deadline aborts it', async () => {
    const fetch = vi.fn(async (_url: string, init: RequestInit) => new Promise<Response>((resolve, reject) => {
      if ((init.headers as Record<string, string>)['EventsGraph-Caller'] !== 'assistant') { resolve(new Response(JSON.stringify({ type: 'message', text: 'ok' }))); return }
      init.signal?.addEventListener('abort', () => reject(new Error('aborted')))
    }))
    const oracle = new RemoteHttpSseOracle(RemoteSourceConfigSchema.parse({ id: 'r', adapter: 'http-sse', baseUrl: 'http://127.0.0.1:9/' }), { fetch: fetch as never, env: {} })
    const context = { id: 'c', label: 'C', streamable: true, params: { type: 'object' as const, properties: {} } }
    await oracle.run(context, sneaky, { id: 'svc' }, {}, { session: 'secret-session', feed: 'secret-feed', by: 'agent' })
    const headers = (fetch.mock.calls[0][1] as RequestInit).headers as Record<string, string>
    expect(headers['EventsGraph-Caller']).toBe('agent')
    expect(JSON.stringify(headers)).not.toMatch(/secret/)
    const controller = new AbortController()
    const asked = oracle.run(context, sneaky, { id: 'svc' }, {}, { session: 's', feed: 'f', by: 'assistant', signal: controller.signal })
    controller.abort()
    await expect(asked).rejects.toThrow('aborted')
  })

  it('runs an older source\'s declared actions as the intents they are', async () => {
    const run = vi.fn(async () => ({ type: 'message', text: 'done' }))
    const registry = new OracleRegistry()
    registry.register({
      id: 'old', run,
      manifest: () => ({ contractVersion: '7', oracle: { id: 'old', label: 'Old' }, contexts: [{ id: 'c', label: 'C', streamable: true, params: { type: 'object', properties: {} }, actions: [{ id: 'ping', label: 'Ping', target: 'node', match: { kind: 'service' }, effect: 'read', result: 'message' }] }] }),
      open: (_c, _p, sink) => { sink({ type: 'snapshot', graph }); return () => {} },
    })
    expect(registry.listManifests()[0].contexts[0].intents).toEqual([{ intent: 'ping', label: 'Ping', target: 'node', on: 'service', effect: 'read', result: 'message' }])
    const session = new Session('s')
    const sub = await session.open({ oracle: 'old', context: 'c', params: {} }, registry)
    const answer = await new Promise<RunIntentAnswer>((resolve) => { void session.runIntent({ feed: sub?.feed as string, intent: 'ping', target: { node: 'svc' }, params: {} }, registry, resolve) })
    expect(answer).toEqual({ ok: true, result: { type: 'message', text: 'done' } })
    expect((run.mock.calls[0] as unknown[])[1]).toMatchObject({ intent: 'ping', on: 'service' })
  })
})

describe('the read deadline', () => {

  const manifest: Manifest = {
    contractVersion: CONTRACT_VERSION,
    oracle: { id: 'slow', label: 'Slow' },
    contexts: [{ id: 'c', label: 'C', streamable: true, params: { type: 'object', properties: {} }, intents: [{ intent: 'ping', label: 'Ping', target: 'node', effect: 'read', result: 'delta' }] }],
  }

  const slow = async (run: OracleAdapter['run']) => {
    const registry = new OracleRegistry()
    registry.register({ id: 'slow', manifest: () => manifest, open: (_c, _p, sink) => { sink({ type: 'snapshot', graph }); return () => {} }, run })
    const session = new Session('s', { actionDeadlineMs: 30 })
    const events: SessionEvent[] = []
    session.on((event) => events.push(event))
    const sub = await session.open({ oracle: 'slow', context: 'c', params: {} }, registry)
    const ask = () => new Promise<RunIntentAnswer>((resolve) => { void session.runIntent({ feed: sub?.feed as string, intent: 'ping', target: { node: 'svc' }, params: {} }, registry, resolve) })
    return { session, sub, events, ask }
  }

  it('answers that the source did not answer, aborts the call, and audits it as timed out', async () => {
    const info = vi.spyOn(logger, 'info')
    let signal: AbortSignal | undefined
    const { events, ask } = await slow((_c, _i, _t, _p, subscriber) => { signal = subscriber?.signal; return new Promise(() => {}) })
    expect(await ask()).toEqual({ ok: false, reason: 'the source did not answer within 1 s' })
    expect(signal?.aborted).toBe(true)
    expect(events.find((e) => e.type === 'IntentRun')).toMatchObject({ intent: 'ping', outcome: 'failed' })
    info.mockRestore()
  })

  it('records the broker\'s outcome as timed out once the call ends after the deadline', async () => {
    const info = vi.spyOn(logger, 'info')
    let finish: (value: unknown) => void = () => {}
    const { ask, sub } = await slow(() => new Promise((resolve) => { finish = resolve }))
    await ask()
    finish({ type: 'delta', delta: { upsertNodes: [{ id: 'late' }] } })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(info.mock.calls.map(([line]) => line as Record<string, unknown>).find((line) => line.audit === 'action')).toMatchObject({ outcome: 'failed', reason: 'timed out' })
    expect(sub?.graph.node('late')).toBeUndefined()
    info.mockRestore()
  })
})
