import { describe, it, expect } from 'vitest'
import Conversation from '../Conversation'
import type { Connection, ToolOutcome } from '../ports'
import { call, catalogue, fakeScene, fakeTools, scriptedModel, text } from './fixtures'

const connection: Connection = { provider: 'test', providerLabel: 'Test', model: 'm', reach: 'device', disclosure: 'nothing leaves' }

const setup = (script: Parameters<typeof scriptedModel>[0], answer?: Parameters<typeof fakeTools>[0], options: { catalogue?: () => ReturnType<typeof catalogue> } = {}) => {
  const scene = fakeScene({ catalogue: options.catalogue })
  const { tools, runs, undone } = fakeTools(answer)
  const conversation = new Conversation({ scene, tools })
  const model = scriptedModel(script)
  conversation.connect(model.port, connection)
  return { conversation, scene, runs, undone, requests: model.requests }
}

const last = (conversation: Conversation) => conversation.state.turns.at(-1)

const waitFor = async (check: () => boolean): Promise<void> => {
  for (let i = 0; i < 100 && !check(); i++) { await new Promise((resolve) => setTimeout(resolve, 0)) }
  expect(check()).toBe(true)
}

describe('Conversation', () => {

  it('answers from the brief with citations, sending a stable system prompt and the brief in the last user turn', async () => {
    const { conversation, requests } = setup([
      (request) => text(`The worst is ${request.messages[0].content.match(/(n\d+) Store/)?.[1] ? `[${request.messages[0].content.match(/(n\d+) Store/)?.[1]}]` : '?'}.`),
      text('Still [n1].'),
    ])
    await conversation.ask('What is worst?')
    const turn = last(conversation)
    expect(turn?.status).toBe('answered')
    expect(turn?.parts).toEqual([{ type: 'text', text: 'The worst is ' }, { type: 'cite', handle: 'n1', ref: { node: 'd' }, title: 'Store', gone: false }, { type: 'text', text: '.' }])
    expect(requests[0].messages).toHaveLength(1)
    expect(requests[0].messages[0].content).toMatch(/^What is worst\?\n\n<scene_data>[\s\S]*<\/scene_data>$/)
    expect(requests[0].system).toContain('Open context: Services (live)')
    expect(requests[0].options.thinking).toBe(false)
    expect(requests[0].tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(['describe_scene', 'get_details', 'find', 'query_scene', 'focus', 'run_read']))

    await conversation.ask('And now?')
    expect(requests[1].system).toBe(requests[0].system)
    expect(requests[1].messages.slice(0, 2)).toEqual(requests[0].messages.concat([{ role: 'assistant', content: 'The worst is [n1].' }]))
  })

  it('runs a read tool at once and gives the model its result', async () => {
    const { conversation, runs, requests } = setup([call('get_details', { node: 'n1' }), text('Done.')])
    await conversation.ask('Tell me about the worst')
    expect(runs).toHaveLength(1)
    expect(runs[0]).toMatchObject({ spec: { id: 'get_details' }, ref: { node: 'd' }, args: {} })
    expect(requests[1].messages.at(-1)).toEqual({ role: 'tool', callId: 'c-get_details', name: 'get_details', content: JSON.stringify({ ok: true, result: { tool: 'get_details' } }) })
    expect(last(conversation)?.toolCalls[0]).toMatchObject({ tool: 'get_details', status: 'done', outcome: 'get_details done' })
  })

  it('refuses a bad call with a reason that names what is allowed, and lets the model retry', async () => {
    const { conversation, runs, requests } = setup([call('filter_kinds', { kinds: ['Services'] }), call('filter_kinds', { kinds: ['service'] }, 'c2'), text('Filtered.')])
    await conversation.ask('Only services')
    expect(JSON.parse(requests[1].messages.at(-1)?.content as string)).toEqual({ ok: false, reason: 'no kind Services; the kinds are service, database' })
    expect(runs.map((r) => r.args)).toEqual([{ kinds: ['service'] }])
    expect(last(conversation)?.toolCalls.map((c) => c.status)).toEqual(['refused', 'done'])
    expect(last(conversation)?.trace.map((t) => t.event)).toEqual(expect.arrayContaining(['ToolCallRefused', 'ToolCallExecuted']))
  })

  it('refuses handles it never gave, raw ids, and tools that do not exist', async () => {
    const { conversation, runs, requests } = setup([call('focus', { node: 'n99' }), call('focus', { node: 'a' }, 'c2'), call('navigate', {}, 'c3'), text('ok')])
    await conversation.ask('Focus')
    expect(runs).toEqual([])
    const reasons = requests.slice(1).map((r) => JSON.parse(r.messages.at(-1)?.content as string).reason)
    expect(reasons[0]).toContain('n99 names nothing yet')
    expect(reasons[1]).toContain('not fit focus')
    expect(reasons[2]).toContain('there is no tool navigate')
  })

  it('waits for approval before a consequential call, and runs it once allowed', async () => {
    const { conversation, runs } = setup([call('run_read', { action: 'expand', node: 'n1' }), text('Found more.')])
    const asked = conversation.ask('Expand the worst')
    await waitFor(() => conversation.state.approval !== undefined)
    expect(runs).toEqual([])
    expect(last(conversation)?.status).toBe('awaiting approval')
    conversation.approve('c-run_read')
    await asked
    expect(runs).toHaveLength(1)
    expect(last(conversation)?.status).toBe('answered')
    expect(last(conversation)?.trace.map((t) => t.event)).toContain('ToolCallApproved')
  })

  it('tells the model when the viewer declines, and remembers "always" for the rest of the conversation', async () => {
    const { conversation, runs, requests } = setup([
      call('run_read', { action: 'expand', node: 'n1' }), text('Fine.'),
      call('run_read', { action: 'expand', node: 'n1' }, 'c2'), text('Ran.'),
      call('run_read', { action: 'expand', node: 'n1' }, 'c3'), text('Ran again.'),
    ])
    const first = conversation.ask('Expand')
    await waitFor(() => conversation.state.approval !== undefined)
    conversation.decline('c-run_read')
    await first
    expect(runs).toEqual([])
    expect(JSON.parse(requests[1].messages.at(-1)?.content as string).reason).toContain('The viewer declined')

    const second = conversation.ask('Expand, really')
    await waitFor(() => conversation.state.approval !== undefined)
    conversation.approve('c2', true)
    await second
    await conversation.ask('Once more')
    expect(runs).toHaveLength(2)
    expect(conversation.state.approval).toBeUndefined()
  })

  it('records an undo for a view change and undoes it, with later changes', async () => {
    const undoFor = (callId: string): ToolOutcome => ({ ok: true, result: {}, summary: 'changed', undo: { callId, label: callId, snapshot: { details: false, layers: { visible: {}, opacity: {}, min: {} }, view: callId } } })
    const { conversation, undone } = setup([call('choose_view', { view: 'map' }, 'u1'), call('filter_kinds', { kinds: [] }, 'u2'), text('ok')], (c) => undoFor(c.callId))
    await conversation.ask('Map, all kinds')
    expect(conversation.state.undoable.map((u) => u.callId)).toEqual(['u1', 'u2'])
    conversation.undo('u1')
    expect(undone.map((u) => u.callId)).toEqual(['u1'])
    expect(conversation.state.undoable).toEqual([])
  })

  it('stops a turn that goes over its tool budget, answering every proposed call', async () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ type: 'tool_call' as const, callId: `t${i}`, name: 'describe_scene', arguments: {} }))
    const { conversation, runs } = setup([[...many, { type: 'done', reason: 'tool_calls' }]])
    await conversation.ask('Loop')
    expect(runs).toHaveLength(8)
    expect(last(conversation)).toMatchObject({ status: 'failed', reason: 'Stopped: the answer needed more than 8 tool calls.' })
  })

  it('stops a turn that keeps calling the model', async () => {
    const { conversation } = setup(Array.from({ length: 7 }, (_, i) => call('describe_scene', {}, `d${i}`)))
    await conversation.ask('Loop')
    expect(last(conversation)?.reason).toBe('Stopped: the answer needed more than 6 model calls.')
  })

  it('shows what the tools returned when the model gives no final answer', async () => {
    const { conversation } = setup([call('describe_scene', {}), [{ type: 'done', reason: 'stop' }]])
    await conversation.ask('Describe')
    expect(last(conversation)?.parts).toEqual([{ type: 'text', text: 'The model gave no answer. The tools returned: describe_scene done' }])
  })

  it('cancels while waiting for approval without running the tool, and keeps the history valid', async () => {
    const { conversation, runs, requests } = setup([call('run_read', { action: 'expand', node: 'n1' }), text('Next.')])
    const asked = conversation.ask('Expand')
    await waitFor(() => conversation.state.approval !== undefined)
    conversation.cancel()
    await asked
    expect(runs).toEqual([])
    expect(last(conversation)?.status).toBe('cancelled')
    await conversation.ask('Something else')
    expect(requests[1].messages.map((m) => m.role)).toEqual(['user'])
  })

  it('refuses a second question while one is running', async () => {
    const { conversation } = setup([call('run_read', { action: 'expand', node: 'n1' }), text('x')])
    const asked = conversation.ask('Expand')
    await waitFor(() => conversation.state.approval !== undefined)
    await conversation.ask('Another')
    expect(conversation.state.turns).toHaveLength(1)
    expect(conversation.state.notice).toContain('Wait for the answer')
    conversation.cancel()
    await asked
  })

  it('starts again when the context changes', async () => {
    let key = 'src/ctx'
    const { conversation, requests } = setup([text('First [n1].'), text('Second.')], undefined, { catalogue: () => catalogue(key) })
    await conversation.ask('Q1')
    expect(conversation.handles.size).toBeGreaterThan(0)
    key = 'src/other'
    conversation.contextChanged(key)
    expect(conversation.state.turns).toEqual([])
    expect(conversation.state.notice).toContain('context changed')
    expect(conversation.handles.size).toBe(0)
    await conversation.ask('Q2')
    expect(requests[1].messages).toHaveLength(1)
  })

  it('ends the turn and starts again after its own open_context, keeping the answer', async () => {
    let key = 'src/ctx'
    let conversation: Conversation | undefined
    const setupResult = setup([call('open_context', { oracle: 'src', context: 'other' })], () => {
      key = 'src/other'
      conversation?.contextChanged(key)
      return { ok: true, result: {}, summary: 'Opened Other.', endsConversation: true }
    }, { catalogue: () => catalogue(key) })
    conversation = setupResult.conversation
    conversation.contextChanged('src/ctx')
    const asked = conversation.ask('Open the other one')
    await waitFor(() => conversation?.state.approval !== undefined)
    conversation.approve('c-open_context')
    await asked
    expect(conversation.state.turns.map((t) => [t.status, t.parts])).toEqual([['answered', [{ type: 'text', text: 'Opened Other.' }]]])
    expect(conversation.state.notice).toContain('new context')
  })

  it('asks for a model before anything else', async () => {
    const conversation = new Conversation({ scene: fakeScene(), tools: fakeTools().tools })
    await conversation.ask('Hi')
    expect(conversation.state.turns).toEqual([])
    expect(conversation.state.notice).toBe('Choose a model first.')
  })

  it('turns thinking on for one question only, and asks for a short answer when told', async () => {
    const { conversation, requests } = setup([text('a'), text('b')])
    conversation.setThinking(true)
    await conversation.ask('Think', { short: true })
    await conversation.ask('Quick')
    expect(requests.map((r) => r.options.thinking)).toEqual([true, false])
    expect(requests[0].messages[0].content).toContain('at most three short sentences')
  })

  it('offers presets for the scene', () => {
    const { conversation } = setup([])
    expect(conversation.presets().map((p) => p.id)).toEqual(['stands-out'])
  })
})

describe('Conversation checks', () => {

  it('reads an oracle written as oracle/context, and names the contexts exactly when it cannot', async () => {
    const { conversation, runs, requests } = setup([call('open_context', { oracle: 'src/other', context: 'other' }), call('open_context', { oracle: 'x', context: 'y' }, 'o2'), text('ok')])
    const asked = conversation.ask('Open other')
    await waitFor(() => conversation.state.approval !== undefined)
    conversation.approve('c-open_context')
    await asked
    expect(runs[0].args).toMatchObject({ oracle: 'src', context: 'other' })
    expect(JSON.parse(requests[2].messages.at(-1)?.content as string).reason).toBe('no context with oracle x and context y; give one of: oracle src with context ctx; oracle src with context other')
  })

  it('refuses a read on an entity that does not offer it', async () => {
    const { conversation, runs, requests } = setup([call('find', { query: 'Alpha' }), call('run_read', { action: 'expand', node: 'n2' }, 'r1'), text('ok')], (c) => c.spec.id === 'find' ? { ok: true, result: [{ entity: c.name({ node: 'a' }) }], summary: 'found' } : { ok: true, result: {}, summary: 'ran' })
    await conversation.ask('Expand Alpha')
    expect(runs.map((r) => r.spec.id)).toEqual(['find'])
    expect(JSON.parse(requests[2].messages.at(-1)?.content as string).reason).toBe('expand does not apply to n2; it offers no reads')
  })
})

describe('Conversation refusals', () => {

  const withSearch = () => ({ ...catalogue(), actions: [...catalogue().actions, { id: 'search', label: 'Search', effect: 'read' as const, target: 'scene' as const, params: { type: 'object' as const, properties: { query: { type: 'string' as const }, limit: { type: 'integer' as const, default: 10 } }, required: ['query'] } }] })

  const reasonOf = (request: { messages: Array<{ content: unknown }> }): string => JSON.parse(request.messages.at(-1)?.content as string).reason

  it('refuses a read missing a required parameter before asking the viewer, saying where the value goes', async () => {
    const { conversation, runs, requests } = setup([call('run_read', { action: 'search' }, 'r1'), call('run_read', { action: 'search', params: { query: 'pump' } }, 'r2'), text('ok')], undefined, { catalogue: withSearch })
    const asked = conversation.ask('Search for pump')
    await waitFor(() => conversation.state.approval !== undefined)
    expect(conversation.state.approval?.callId).toBe('r2')
    expect(reasonOf(requests[1])).toBe('query is required. Call run_read with params: {"query":"<string>","limit":10}')
    conversation.approve('r2')
    await asked
    expect(runs.map((r) => r.args.params)).toEqual([{ query: 'pump', limit: 10 }])
  })

  it('names the expected type when a parameter has the wrong one', async () => {
    const { conversation, requests } = setup([call('run_read', { action: 'search', params: { query: 'x', limit: 'many' } }), text('ok')], undefined, { catalogue: withSearch })
    await conversation.ask('Search')
    expect(reasonOf(requests[1])).toBe('limit must be a number. Call run_read with params: {"query":"<string>","limit":10}')
  })

  it('ends the turn when the same call is refused twice, naming the refusal', async () => {
    const { conversation, runs } = setup([call('run_read', { action: 'search', params: { limit: 5 } }, 'r1'), call('run_read', { params: { limit: 5 }, action: 'search' }, 'r2'), text('never')], undefined, { catalogue: withSearch })
    await conversation.ask('Search')
    expect(runs).toEqual([])
    expect(last(conversation)).toMatchObject({ status: 'failed', reason: 'Stopped: the model repeated a call that was refused. Refused: run_read: query is required. Call run_read with params: {"query":"<string>","limit":10}.' })
  })

  it('lists the distinct refusals when a budget stops the turn', async () => {
    const script = [call('focus', {}, 'f0'), ...Array.from({ length: 6 }, (_, i) => call('describe_scene', { kind: `k${i}` }, `d${i}`))]
    const { conversation } = setup(script)
    await conversation.ask('Loop')
    expect(last(conversation)?.reason).toMatch(/^Stopped: the answer needed more than 6 model calls\. Refused: focus: give a node or link handle; describe_scene: no kind k0; the kinds are service, database; describe_scene: no kind k1/)
  })

  it('does not count a declined call as a refusal', async () => {
    const { conversation } = setup([call('run_read', { action: 'expand', node: 'n1' }, 'a1'), call('run_read', { action: 'expand', node: 'n1' }, 'a2'), text('fine')])
    const asked = conversation.ask('Expand')
    await waitFor(() => conversation.state.approval?.callId === 'a1')
    conversation.decline('a1')
    await waitFor(() => conversation.state.approval?.callId === 'a2')
    conversation.decline('a2')
    await asked
    expect(last(conversation)?.status).toBe('answered')
  })
})

describe('Conversation writes', () => {

  const withWrite = () => ({ ...catalogue(), actions: [...catalogue().actions, { id: 'restart', label: 'Restart', effect: 'write' as const, target: 'scene' as const }] })
  const propose = (id: string) => call('propose_write', { action: 'restart' }, id)
  const written = 'propose_write{action:<|"|>restart<|"|>}'

  it.each([
    ['agreed to', { agreed: true, message: 'Restart requested' }],
    ['declined', { agreed: false }],
  ])('puts a change to the viewer once per question: one %s is answered again from the first answer', async (_name, result) => {
    const { conversation, runs, requests } = setup([propose('w1'), propose('w2'), text('Done.'), propose('w3'), text('Again.')], () => ({ ok: true, result, summary: 'answered' }), { catalogue: withWrite })
    await conversation.ask('Restart it')
    expect(runs).toHaveLength(1)
    expect(JSON.parse(requests[2].messages.at(-1)?.content as string)).toMatchObject({ ok: true, result, note: expect.stringContaining('already proposed') })
    expect(last(conversation)).toMatchObject({ status: 'answered', toolCalls: [{ status: 'done' }] })
    await conversation.ask('Restart it once more')
    expect(runs).toHaveLength(2)
  })

  it('never shows or runs a call written as text: it says nothing ran, once, then stops', async () => {
    const retried = setup([text(written), propose('w1'), text('Requested.')], undefined, { catalogue: withWrite })
    await retried.conversation.ask('Restart it')
    expect(retried.requests[1].messages.at(-1)).toEqual({ role: 'user', content: 'That was only text, so nothing ran. Call the tool itself.' })
    expect(retried.runs).toHaveLength(1)
    expect(last(retried.conversation)?.parts).toEqual([{ type: 'text', text: 'Requested.' }])

    const stuck = setup([text(written), text(`I will.\n\n${written}`)], undefined, { catalogue: withWrite })
    await stuck.conversation.ask('Restart it')
    expect(stuck.runs).toEqual([])
    expect(last(stuck.conversation)).toMatchObject({ status: 'failed', reason: 'Stopped: the model wrote a tool call as text instead of making it.' })
  })

  it('keeps the question with its correction when the history is over its budget', async () => {
    const model = scriptedModel([text(written), text('Ok.')])
    const conversation = new Conversation({ scene: fakeScene({ catalogue: withWrite }), tools: fakeTools().tools, historyTokens: 1 })
    conversation.connect(model.port, connection)
    await conversation.ask('Restart it')
    expect(model.requests[1].messages[0].content).toMatch(/^Restart it/)
  })

  it('knows the same change however its arguments are written, and another target as another change', async () => {
    const onNode = () => ({ ...catalogue(), actions: [...catalogue().actions, { id: 'restart', label: 'Restart', effect: 'write' as const, target: 'scene' as const, params: { type: 'object' as const, properties: { force: { type: 'boolean' as const, default: false } } } }] })
    const { conversation, runs } = setup([
      propose('w1'), call('propose_write', { params: {}, action: 'restart' }, 'w2'), call('propose_write', { action: 'restart', node: null, params: { force: false } }, 'w3'),
      call('propose_write', { action: 'restart', params: { force: true } }, 'w4'), text('Done.'),
    ], () => ({ ok: true, result: { agreed: false }, summary: 'declined' }), { catalogue: onNode })
    await conversation.ask('Restart it')
    expect(runs.map((run) => run.args.params)).toEqual([{ force: false }, { force: true }])
  })

  it.each([
    '<propose_write action="restart" />', 'propose_write(action=\'restart\')', 'I will.\n\n```\npropose_write {"action": "restart"}\n```',
  ])('recognises the call in %s', async (answer) => {
    const { conversation, requests } = setup([text(answer), text('Ok.')], undefined, { catalogue: withWrite })
    await conversation.ask('Restart it')
    expect(requests).toHaveLength(2)
  })

  it('leaves an answer that lists what the tools do alone', async () => {
    const answer = 'I can:\n- find (look up a node by name)\n- focus (move the camera to a node)\n- home(): go back\nfind (note: names only)'
    const { conversation, requests } = setup([text(answer)])
    await conversation.ask('What can you do?')
    expect(requests).toHaveLength(1)
    expect(last(conversation)).toMatchObject({ status: 'answered', parts: [{ type: 'text', text: expect.stringContaining('look up a node by name') }] })
  })

  it('leaves an answer that only mentions a tool\'s name alone', async () => {
    const { conversation } = setup([text('I can find it, or focus (if you like) on [n1].')])
    await conversation.ask('What can you do?')
    expect(last(conversation)?.status).toBe('answered')
  })
})
