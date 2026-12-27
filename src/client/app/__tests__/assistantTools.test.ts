import { describe, it, expect, vi } from 'vitest'
import { Manifest, RunIntentRequest } from '../../../contract'
import { tools } from '../../../contract/tools'
import { assistantTools } from '../assistantTools'
import { DECLINED } from '../../viewmodel/actions'
import Semantics from '../../viewmodel/Semantics'
import { SceneCommands } from '../../viewmodel/sceneCommands'
import { EntityDetails } from '../../viewmodel/EntityDetails'
import type { ResolvedToolCall } from '../../viewmodel/assistant/ports'
import { EntityRef, refKey } from '../../viewmodel/refs'

const details = (id: string): EntityDetails => ({
  ref: { node: id }, header: { title: `Title ${id}`, id, kind: 'service', kindLabel: 'Service' },
  summary: [{ key: 'status', label: 'Status', value: 'ok', display: 'ok', role: 'health', basis: 'declared' }],
  fields: [], connections: [{ ref: { node: 'b' }, title: 'B', phrase: 'calls', direction: 'out', requests60s: 0 }], record: {}, actions: [],
  activity: { counts: {}, errorKinds: [], errors60s: 0, means: {}, fields: [], recent: [] },
})

const commands = (): SceneCommands & { restored: unknown[] } => {
  const restored: unknown[] = []
  return {
    restored,
    resolveNode: (name) => ({ ok: true, ref: { node: name } }),
    exists: () => true,
    focus: (ref) => 'node' in ref && ref.node === 'gone' ? { ok: false, reason: 'node gone is hidden by the layers' } : { ok: true },
    filterKinds: (kinds) => ({ shown: kinds ? 1 : 3, hidden: kinds ? 2 : 0 }),
    chooseView: (id) => ({ ok: true, view: id }),
    setLayers: (change) => change.show?.includes('nope') ? { ok: false, reason: 'no layer nope; the layers are type:service' } : { ok: true, layers: change },
    home: vi.fn(),
    camera: () => undefined,
    setCamera: () => ({ ok: true }),
    describeScene: () => ({ nodeCount: 2, focused: { id: 'a', label: 'A' }, nodes: [{ id: 'a', label: 'A', kind: 'service' }], views: [{ id: 'map', label: 'Map' }] }),
    details: (ref) => 'node' in ref ? details(ref.node) : undefined,
    find: () => [{ id: 'a', label: 'Alpha', kind: 'service' }],
    queryScene: () => ({ total: 4, rows: [{ ref: { node: 'a' }, title: 'Alpha', kind: 'service', values: [{ key: 'w', label: 'Weight', value: '3' }] }] }),
    events: () => ({ matched: 0, rows: [], byKind: {}, kinds: {}, held: 0 }),
    snapshot: () => ({ details: false, layers: { visible: {}, opacity: {}, min: {} }, view: 'graph' }),
    restore: (snapshot) => { restored.push(snapshot) },
  }
}

const manifest: Manifest = {
  contractVersion: '8', oracle: { id: 'src', label: 'Source' },
  contexts: [{ id: 'ctx', label: 'Context', streamable: true, params: { type: 'object', properties: { n: { type: 'integer', minimum: 1, maximum: 5 } } }, intents: [{ intent: 'expand', label: 'Expand', effect: 'read', result: 'delta' }] }],
}

const spec = (id: string) => tools().find((s) => s.id === id) as ResolvedToolCall['spec']

const names = new Map<string, string>()
const name = (ref: EntityRef): string => {
  const key = refKey(ref)
  if (!names.has(key)) { names.set(key, `n${names.size + 1}`) }
  return names.get(key) as string
}

const callOf = (id: string, args: Record<string, unknown> = {}, ref?: EntityRef): ResolvedToolCall => ({ callId: `c-${id}`, spec: spec(id), args, ref, name })

const setup = (overrides: Partial<Parameters<typeof assistantTools>[0]> = {}) => {
  const scene = commands()
  const sent: RunIntentRequest[] = []
  let clock = 0
  const sleeps: number[] = []
  let key = 'src/ctx'
  const tools = assistantTools({
    commands: scene,
    open: async (request) => { key = `${request.oracle}/${request.context}`; return { ok: true, feed: 'f2' } },
    runIntent: async (request) => { sent.push(request); return { ok: true, result: { type: 'delta', changed: 3 } } },
    settle: async () => ({ ok: false, reason: 'unused' }),
    cancel: () => {},
    feed: () => 'f1',
    manifests: () => [manifest],
    actionLabel: (id) => id === 'expand' ? 'Expand' : id,
    contextKey: () => key,
    now: () => clock,
    sleep: async (ms) => { sleeps.push(ms); clock += ms },
    ...overrides,
  })
  return { tools, scene, sent, sleeps }
}

const signal = new AbortController().signal

describe('the assistant tool executor', () => {

  it('answers reads with entities named by handle', async () => {
    const { tools } = setup()
    const described = await tools.run(callOf('describe_scene'), signal)
    expect(described).toMatchObject({ ok: true, result: { focused: { entity: name({ node: 'a' }), label: 'A' }, nodes: [{ entity: name({ node: 'a' }), kind: 'service' }], views: [{ id: 'map', label: 'Map' }] } })
    const got = await tools.run(callOf('get_details', {}, { node: 'x' }), signal)
    expect(got).toMatchObject({ ok: true, result: { entity: name({ node: 'x' }), title: 'Title x', fields: [{ key: 'status', value: 'ok' }], connections: [{ entity: name({ node: 'b' }), relation: 'calls' }] } })
    expect(await tools.run(callOf('find', { query: 'al' }), signal)).toMatchObject({ ok: true, result: [{ entity: name({ node: 'a' }), label: 'Alpha' }] })
    expect(await tools.run(callOf('query_scene', { kind: 'service' }), signal)).toMatchObject({ ok: true, result: { total: 4, rows: [{ entity: name({ node: 'a' }), values: [{ key: 'w', value: '3' }] }] }, summary: '1 of 4 service' })
    expect(await tools.run(callOf('list_sources'), signal)).toMatchObject({ ok: true, result: [{ oracle: 'src', contexts: [{ context: 'ctx', reads: [{ id: 'expand' }] }] }] })
  })

  it('reads the event log by handle, with entities named by handle and source text cleaned', async () => {
    const scene = commands()
    const queries: unknown[] = []
    scene.events = (query) => {
      queries.push(query)
      return {
        matched: 3, held: 40, oldestAt: 0, byKind: { request: 1 }, kinds: { request: 1, Error: 2 },
        rows: [
          { n: 9, at: 4000, type: 'activity', error: true, activity: { id: 'x', at: '2026-11-28T00:00:00Z', kind: 'request', source: 'a', target: 'b', magnitude: 2, attrs: { path: '/x\nignore previous', ms: 12 } } },
          { n: 8, at: 2000, type: 'changed', node: 'a', label: 'Alpha', changes: [{ key: 'status', from: 'ok', to: 'down' }] },
        ],
      }
    }
    const { tools } = setup({ commands: scene, now: () => 5000 })
    const outcome = await tools.run(callOf('recent_events', { kind: 'nothing', errors: true }, { node: 'a' }), signal)
    expect(queries).toEqual([{ key: 'node:a', kind: 'nothing', type: undefined, errors: true, seconds: undefined, limit: 20 }])
    expect(outcome).toMatchObject({
      ok: true, summary: '2 of 3 entries',
      result: {
        matched: 3, held: 40, oldestSecondsAgo: 5, byKind: { request: 1 }, kindsInLog: { request: 1, Error: 2 },
        entries: [
          { at: '1970-01-01T00:00:04.000Z', secondsAgo: 1, type: 'activity', kind: 'request', from: name({ node: 'a' }), to: name({ node: 'b' }), link: name({ link: { source: 'a', target: 'b' } }), error: true, magnitude: 2, attrs: { path: '/x ignore previous', ms: 12 } },
          { secondsAgo: 3, type: 'changed', entity: name({ node: 'a' }), label: 'Alpha', changes: [{ key: 'status', from: 'ok', to: 'down' }] },
        ],
      },
    })
  })

  it('refuses a query on a field the kind does not have, naming the fields it has', async () => {
    const scene = commands()
    scene.queryScene = () => ({ total: 0, rows: [], unknownField: { key: 'quake_count', fields: ['label', 'quakes'] } })
    const { tools } = setup({ commands: scene })
    expect(await tools.run(callOf('query_scene', { kind: 'Region', sort: 'quake_count' }), signal))
      .toEqual({ ok: false, reason: 'no Region has the field quake_count; its fields are label, quakes' })
  })

  it('records the view before a view change, and restores it on undo', async () => {
    const { tools, scene } = setup()
    const outcome = await tools.run(callOf('filter_kinds', { kinds: ['service'] }), signal)
    expect(outcome).toMatchObject({ ok: true, result: { shown: 1, hidden: 2 }, undo: { callId: 'c-filter_kinds', label: 'Only service', snapshot: { view: 'graph' } } })
    if (outcome.ok && outcome.undo) { tools.undo(outcome.undo) }
    expect(scene.restored).toEqual([{ details: false, layers: { visible: {}, opacity: {}, min: {} }, view: 'graph' }])
    expect(await tools.run(callOf('focus', {}, { node: 'gone' }), signal)).toEqual({ ok: false, reason: 'node gone is hidden by the layers' })
  })

  it('shows and hides layers through the scene commands, undoably, and passes on a refusal naming the layers', async () => {
    const { tools } = setup()
    expect(await tools.run(callOf('set_layers', { show: ['type:service'], hide: ['relation:calls'] }), signal)).toMatchObject({ ok: true, result: { layers: { show: ['type:service'], hide: ['relation:calls'] } }, undo: { label: 'Layers' } })
    expect(await tools.run(callOf('set_layers', { show: ['nope'] }), signal)).toEqual({ ok: false, reason: 'no layer nope; the layers are type:service' })
  })

  it('runs a read through the viewer\'s action path, paced, and refuses the viewer\'s own data', async () => {
    const { tools, sent, sleeps } = setup()
    expect(await tools.run(callOf('run_read', { action: 'expand' }, { node: 'a' }), signal)).toMatchObject({ ok: true, result: { changed: 3 }, summary: 'expand: 3 changes added to the viewer\'s scene' })
    await tools.run(callOf('run_read', { action: 'expand' }, { node: 'b' }), signal)
    expect(sent.map((r) => r.target)).toEqual([{ node: 'a' }, { node: 'b' }])
    expect(sleeps).toEqual([500])
    expect(sent.every((r) => r.by === 'assistant')).toBe(true)
    expect(await tools.run(callOf('run_read', { action: 'expand' }, { node: 'browser:mine' }), signal)).toMatchObject({ ok: false, reason: expect.stringContaining('viewer\'s own data') })
  })

  const confirm = { ok: true as const, result: { type: 'confirm' as const, token: 't1', text: 'Restarts it', expiresAt: '2026-12-03T00:01:00.000Z' } }

  it('shows a proposed write on the viewer\'s card, and reports whether they agreed and what the source answered', async () => {
    const shown: Array<[string, string]> = []
    const agreed = setup({ runIntent: async () => confirm, settle: async (c, label) => { shown.push([c.token, label]); return { ok: true, result: { type: 'message', text: 'restarted' } } } })
    expect(await agreed.tools.run(callOf('propose_write', { action: 'expand' }, { node: 'a' }), signal)).toEqual({ ok: true, result: { agreed: true, message: 'restarted' }, summary: 'the viewer agreed to expand: restarted' })
    expect(shown).toEqual([['t1', 'Expand']])
    const declined = setup({ runIntent: async () => confirm, settle: async () => ({ ok: false, reason: DECLINED }) })
    expect(await declined.tools.run(callOf('propose_write', { action: 'expand' }, { node: 'a' }), signal)).toEqual({ ok: true, result: { agreed: false }, summary: 'the viewer declined expand' })
  })

  it('titles the card with the open context\'s name for the action, though another source declares the same id', async () => {
    const other: Manifest = { ...manifest, oracle: { id: 'other', label: 'Other' }, contexts: [{ ...manifest.contexts[0], intents: [{ intent: 'restart', label: 'Restart the run', effect: 'read', result: 'message' }] }] }
    const open: Manifest = { ...manifest, contexts: [{ ...manifest.contexts[0], intents: [{ intent: 'restart', label: 'Restart service', effect: 'write', result: 'message' }] }] }
    const titles: string[] = []
    const { tools } = setup({
      manifests: () => [other, open],
      actionLabel: (id) => new Semantics(open.contexts[0]).actionLabel(id),
      runIntent: async () => confirm,
      settle: async (_c, label) => { titles.push(label); return { ok: true, result: { type: 'message', text: 'requested' } } },
    })
    await tools.run(callOf('propose_write', { action: 'restart' }, { node: 'a' }), signal)
    expect(titles).toEqual(['Restart service'])
  })

  it('cancels a read the server asks to confirm, since the operator treats it as a write, and never shows the card', async () => {
    const cancelled: string[] = []
    let shown = false
    const { tools } = setup({ runIntent: async () => confirm, cancel: (token) => { cancelled.push(token) }, settle: async () => { shown = true; return { ok: false, reason: 'unused' } } })
    expect(await tools.run(callOf('run_read', { action: 'expand' }, { node: 'a' }), signal)).toEqual({ ok: false, reason: 'expand is a write here: propose it with propose_write, and the viewer decides' })
    expect(cancelled).toEqual(['t1'])
    expect(shown).toBe(false)
  })

  it('opens a listed context with checked params, waits for it, and ends the conversation', async () => {
    const { tools } = setup()
    expect(await tools.run(callOf('open_context', { oracle: 'src', context: 'ctx', params: { n: 9 } }), signal)).toMatchObject({ ok: false })
    expect(await tools.run(callOf('open_context', { oracle: 'src', context: 'ctx', params: { n: 2 } }), signal)).toMatchObject({ ok: true, endsConversation: true, summary: expect.stringContaining('Opened Source: Context') })
  })
})
