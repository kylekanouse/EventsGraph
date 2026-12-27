import { describe, it, expect } from 'vitest'
import OllamaModel from '../ollama'
import OpenAiCompatibleModel from '../openaiCompatible'
import ProviderDirectory from '../../client/assistant/directory'
import { credentialStore } from '../../client/assistant/credentials'
import type { ModelEvent, ModelRequest } from '../../contract/assistant'

// A streamed body cut at arbitrary points, as a network delivers it.
const body = (text: string, cuts: number = 7): ReadableStream<Uint8Array> => {
  const bytes = new TextEncoder().encode(text)
  const size = Math.ceil(bytes.length / cuts)
  return new ReadableStream({
    start(controller) {
      for (let at = 0; at < bytes.length; at += size) { controller.enqueue(bytes.slice(at, at + size)) }
      controller.close()
    },
  })
}

type Sent = { url: string, init?: RequestInit }

const fakeFetch = (respond: (url: string, init?: RequestInit) => Response) => {
  const sent: Sent[] = []
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    sent.push({ url, init })
    return respond(url, init)
  }) as typeof fetch
  return { fetcher, sent }
}

const request: ModelRequest = {
  system: 'SYSTEM',
  messages: [
    { role: 'user', content: 'Q' },
    { role: 'assistant', content: '', toolCalls: [{ callId: 'c1', name: 'find', arguments: { query: 'a' } }] },
    { role: 'tool', callId: 'c1', name: 'find', content: '{"ok":true}' },
  ],
  tools: [{ name: 'find', description: 'Find', parameters: { type: 'object', properties: { query: { type: 'string' } } } }],
  options: { thinking: false, maxTokens: 500 },
}

const collect = async (events: AsyncIterable<ModelEvent>): Promise<ModelEvent[]> => {
  const out: ModelEvent[] = []
  for await (const event of events) { out.push(event) }
  return out
}

describe('the Ollama adapter', () => {

  const answered = async (...parts: string[]): Promise<ModelEvent[]> => {
    const lines = [...parts.map((content) => ({ message: { role: 'assistant', content }, done: false })), { message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop' }]
    const { fetcher } = fakeFetch(() => new Response(body(lines.map((line) => JSON.stringify(line)).join('\n') + '\n')))
    const events = await collect(new OllamaModel({ model: 'gemma4:26b', fetch: fetcher }).stream(request, new AbortController().signal))
    return events.filter((event) => event.type === 'text' || event.type === 'thinking')
  }

  it('keeps a reasoning channel that arrives inside the answer out of it, wherever the stream is cut', async () => {
    expect(await answered('thought', '\n', '<channel|>', 'It was declined.')).toEqual([{ type: 'text', delta: 'It was declined.' }])
    expect(await answered('thou', 'ght\nWait, the tool ', 'answered.<chan', 'nel|>It was', ' declined.')).toEqual([
      { type: 'thinking', delta: 'Wait, the tool answered.' }, { type: 'text', delta: 'It was' }, { type: 'text', delta: ' declined.' },
    ])
  })

  it('drops the channel\'s name alone when nothing marks its end, and leaves any other answer as it is', async () => {
    expect(await answered('thought', '\n', 'It was', ' declined.')).toEqual([{ type: 'text', delta: 'It was declined.' }])
    expect(await answered('thought', 'ful answer')).toEqual([{ type: 'text', delta: 'thoughtful answer' }])
    expect(await answered('thought')).toEqual([{ type: 'text', delta: 'thought' }])
    expect(await answered('I thought\n', 'so')).toEqual([{ type: 'text', delta: 'I thought\n' }, { type: 'text', delta: 'so' }])
  })

  it('takes the last paragraph of an unmarked channel as the answer, without the stray characters it can leave', async () => {
    expect(await answered('\nthought', '\nI should report it.\n\nSo now I will.', '\n\nLedger has crashed.')).toEqual([
      { type: 'thinking', delta: 'I should report it.\n\nSo now I will.' }, { type: 'text', delta: 'Ledger has crashed.' },
    ])
    expect(await answered('thought\n坐', 'Ledger has crashed.')).toEqual([{ type: 'text', delta: 'Ledger has crashed.' }])
    expect(await answered('\nthought\n落地')).toEqual([])
    expect(await answered('thought\n今日は晴れ')).toEqual([{ type: 'text', delta: '今日は晴れ' }])
    expect(await answered('\nIt', ' was.')).toEqual([{ type: 'text', delta: '\nIt' }, { type: 'text', delta: ' was.' }])
  })

  it('streams thinking, text and tool calls from NDJSON, and sends the native chat request', async () => {
    const ndjson = [
      { message: { role: 'assistant', content: '', thinking: 'hm' }, done: false },
      { message: { role: 'assistant', content: 'Hel' }, done: false },
      { message: { role: 'assistant', content: 'lo' }, done: false },
      { message: { role: 'assistant', content: '', tool_calls: [{ function: { name: 'focus', arguments: { node: 'n2' } } }] }, done: false },
      { message: { role: 'assistant', content: '' }, done: true, done_reason: 'stop', prompt_eval_count: 120, eval_count: 9 },
    ].map((line) => JSON.stringify(line)).join('\n') + '\n'
    const { fetcher, sent } = fakeFetch(() => new Response(body(ndjson)))
    const events = await collect(new OllamaModel({ model: 'gemma4:26b', fetch: fetcher }).stream(request, new AbortController().signal))
    expect(events).toEqual([
      { type: 'thinking', delta: 'hm' },
      { type: 'text', delta: 'Hel' },
      { type: 'text', delta: 'lo' },
      { type: 'tool_call', callId: 'call-1', name: 'focus', arguments: { node: 'n2' } },
      { type: 'usage', inputTokens: 120, outputTokens: 9 },
      { type: 'done', reason: 'tool_calls' },
    ])
    expect(sent[0].url).toBe('http://127.0.0.1:11434/api/chat')
    const sentBody = JSON.parse(sent[0].init?.body as string)
    expect(sentBody).toMatchObject({ model: 'gemma4:26b', stream: true, think: false, options: { num_predict: 500 } })
    expect(sentBody.messages).toEqual([
      { role: 'system', content: 'SYSTEM' },
      { role: 'user', content: 'Q' },
      { role: 'assistant', content: '', tool_calls: [{ function: { name: 'find', arguments: { query: 'a' } } }] },
      { role: 'tool', content: '{"ok":true}', tool_name: 'find' },
    ])
    expect(sentBody.tools[0]).toEqual({ type: 'function', function: request.tools[0] })
  })

  it('reports a refusal and a server that cannot be reached', async () => {
    const refused = fakeFetch(() => new Response(JSON.stringify({ error: 'model not found' }), { status: 404 }))
    expect(await collect(new OllamaModel({ model: 'x', fetch: refused.fetcher }).stream(request, new AbortController().signal)))
      .toEqual([{ type: 'error', message: 'Ollama refused the request (404: model not found)', retryable: false }])
    const down = (async () => { throw new TypeError('Failed to fetch') }) as unknown as typeof fetch
    const [event] = await collect(new OllamaModel({ model: 'x', fetch: down }).stream(request, new AbortController().signal))
    expect(event).toMatchObject({ type: 'error', retryable: true })
  })
})

describe('the OpenAI-compatible adapter', () => {

  it('puts tool call arguments back together from SSE pieces, and reports usage', async () => {
    const chunks = [
      { choices: [{ delta: { content: 'Look' } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, id: 'call_a', function: { name: 'query_', arguments: '{"kind":' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 0, function: { name: 'scene', arguments: '"service","limit":3}' } }] } }] },
      { choices: [{ delta: { tool_calls: [{ index: 1, id: 'call_b', function: { name: 'home', arguments: '' } }] } }] },
      { choices: [{ delta: {}, finish_reason: 'tool_calls' }] },
      { choices: [], usage: { prompt_tokens: 50, completion_tokens: 7, prompt_tokens_details: { cached_tokens: 40 } } },
    ]
    const stream = chunks.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`).join('') + 'data: [DONE]\n\n'
    const { fetcher, sent } = fakeFetch(() => new Response(body(stream, 11)))
    const model = new OpenAiCompatibleModel({ id: 'lmstudio:x', baseUrl: 'http://127.0.0.1:1234/v1/', model: 'x', fetch: fetcher, credential: () => 'secret' })
    const events = await collect(model.stream(request, new AbortController().signal))
    expect(events).toEqual([
      { type: 'text', delta: 'Look' },
      { type: 'usage', inputTokens: 50, outputTokens: 7, cachedTokens: 40 },
      { type: 'tool_call', callId: 'call_a', name: 'query_scene', arguments: { kind: 'service', limit: 3 } },
      { type: 'tool_call', callId: 'call_b', name: 'home', arguments: {} },
      { type: 'done', reason: 'tool_calls' },
    ])
    expect(sent[0].url).toBe('http://127.0.0.1:1234/v1/chat/completions')
    expect((sent[0].init?.headers as Record<string, string>).Authorization).toBe('Bearer secret')
    const sentBody = JSON.parse(sent[0].init?.body as string)
    expect(sentBody.messages[2]).toEqual({ role: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'find', arguments: '{"query":"a"}' } }] })
    expect(sentBody.messages[3]).toEqual({ role: 'tool', tool_call_id: 'c1', content: '{"ok":true}' })
  })

  it('reports an error answered in the stream', async () => {
    const { fetcher } = fakeFetch(() => new Response(body('data: {"error":{"message":"rate limited"}}\n\n')))
    const model = new OpenAiCompatibleModel({ id: 'x', baseUrl: 'http://x/v1/', model: 'x', fetch: fetcher })
    expect(await collect(model.stream(request, new AbortController().signal))).toEqual([{ type: 'error', message: 'rate limited', retryable: false }])
  })
})

describe('the provider directory', () => {

  it('lists Ollama models that declare tools, the preferred one first, and says why others cannot be used', async () => {
    const { fetcher } = fakeFetch((url, init) => {
      if (url.endsWith('/api/tags')) { return Response.json({ models: [{ name: 'tiny:1b', model: 'tiny:1b' }, { name: 'gemma4:26b', model: 'gemma4:26b' }, { name: 'other:7b', model: 'other:7b' }] }) }
      if (url.endsWith('/api/show')) {
        const model = JSON.parse(init?.body as string).model
        return Response.json({ capabilities: model === 'tiny:1b' ? ['completion'] : ['completion', 'tools'], model_info: { 'gemma4.context_length': 262144 } })
      }
      throw new TypeError('Failed to fetch')
    })
    const options = await new ProviderDirectory(credentialStore(() => undefined), { fetch: fetcher }).list()
    expect(options.map((o) => [o.id, o.available])).toEqual([
      ['ollama:gemma4:26b', true], ['ollama:other:7b', true], ['ollama:tiny:1b', false], ['lmstudio', false],
    ])
    expect(options[2].reason).toBe('tiny:1b does not declare tool support')
    expect(options[0].connection).toMatchObject({ reach: 'device', disclosure: expect.stringContaining('Nothing leaves this computer') })
    expect(options[3].reason).toContain('LM Studio')
  })

  it('builds the port for a chosen option, and none for an unavailable one', () => {
    const directory = new ProviderDirectory(credentialStore(() => undefined))
    const connection = { provider: 'ollama', providerLabel: 'Ollama', model: 'm', reach: 'device' as const, disclosure: '' }
    expect(directory.port({ id: 'ollama:m', available: true, connection })?.id).toBe('ollama:m')
    expect(directory.port({ id: 'ollama:m', available: false, connection })).toBeUndefined()
  })
})

describe('credentials', () => {

  it('keeps credentials in memory, and in session storage only when asked', () => {
    const saved = new Map<string, string>()
    const storage = { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => { saved.set(k, v) }, removeItem: (k: string) => { saved.delete(k) } } as unknown as Storage
    const store = credentialStore(() => storage)
    store.set('openrouter', 'k1', false)
    expect(store.get('openrouter')).toBe('k1')
    expect(saved.size).toBe(0)
    store.set('openrouter', 'k2', true)
    expect(saved.get('eventsgraph:assistant:credential:openrouter')).toBe('k2')
    store.clear('openrouter')
    expect(store.get('openrouter')).toBeUndefined()
    expect(saved.size).toBe(0)
  })
})
