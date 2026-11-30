import type { ChatMessage, ModelCapabilities, ModelEvent, ModelRequest } from '../contract/assistant'
import { Fetch, ModelStream, failure, sse } from './stream'

export interface OpenAiCompatibleOptions {
  id: string
  baseUrl: string
  model: string
  headers?: Record<string, string>
  credential?: () => string | undefined
  fetch?: Fetch
}

interface Delta {
  content?: string | null
  reasoning?: string | null
  reasoning_content?: string | null
  tool_calls?: Array<{ index?: number, id?: string, function?: { name?: string, arguments?: string } }>
}

interface Chunk {
  choices?: Array<{ delta?: Delta, finish_reason?: string | null }>
  usage?: { prompt_tokens?: number, completion_tokens?: number, prompt_tokens_details?: { cached_tokens?: number } }
  error?: { message?: string }
}

export const toOpenAiMessages = (system: string, messages: ChatMessage[]): Array<Record<string, unknown>> => [
  { role: 'system', content: system },
  ...messages.map((message) => {
    if (message.role === 'tool') { return { role: 'tool', tool_call_id: message.callId, content: message.content } }
    if (message.role === 'assistant' && message.toolCalls?.length) {
      return {
        role: 'assistant', content: message.content || null,
        tool_calls: message.toolCalls.map((call) => ({ id: call.callId, type: 'function', function: { name: call.name, arguments: typeof call.arguments === 'string' ? call.arguments : JSON.stringify(call.arguments ?? {}) } })),
      }
    }
    return { role: message.role, content: message.content }
  }),
]

const parseArguments = (text: string): unknown => {
  if (!text.trim()) { return {} }
  try { return JSON.parse(text) } catch { return text }
}

/**
 * OpenAiCompatibleModel
 *
 * @description A model behind an OpenAI-compatible chat completions endpoint, streamed as server-sent events: LM
 *              Studio on the viewer's computer, or a cloud service with the viewer's own credential. Tool call
 *              arguments arrive in pieces and are put back together by index.
 */

export default class OpenAiCompatibleModel implements ModelStream {

  readonly id: string

  private _options: OpenAiCompatibleOptions

  private _fetch: Fetch

  constructor(options: OpenAiCompatibleOptions) {
    this._options = options
    this._fetch = options.fetch ?? ((...args) => fetch(...args))
    this.id = options.id
  }

  async capabilities(): Promise<ModelCapabilities> { return { tools: true, thinking: false, vision: false } }

  async *stream(request: ModelRequest, signal: AbortSignal): AsyncGenerator<ModelEvent> {
    const credential = this._options.credential?.()
    let response: Response
    try {
      response = await this._fetch(`${this._options.baseUrl.replace(/\/$/, '')}/chat/completions`, {
        method: 'POST',
        signal,
        headers: { 'Content-Type': 'application/json', ...(credential ? { Authorization: `Bearer ${credential}` } : {}), ...this._options.headers },
        body: JSON.stringify({
          model: this._options.model,
          messages: toOpenAiMessages(request.system, request.messages),
          tools: request.tools.map((tool) => ({ type: 'function', function: tool })),
          stream: true,
          stream_options: { include_usage: true },
          max_tokens: request.options.maxTokens,
          ...(request.options.temperature !== undefined ? { temperature: request.options.temperature } : {}),
        }),
      })
    } catch (err) {
      if (signal.aborted) { return }
      yield { type: 'error', message: `${this._options.baseUrl} did not answer: ${(err as Error).message}`, retryable: true }
      return
    }
    if (!response.ok || !response.body) { yield { type: 'error', message: `The model refused the request (${await failure(response)})`, retryable: response.status === 429 || response.status >= 500 }; return }

    const calls = new Map<number, { id?: string, name: string, args: string }>()
    let finish: string | undefined
    try {
      for await (const event of sse(response.body, signal)) {
        if (event.data === '[DONE]') { break }
        const chunk = JSON.parse(event.data) as Chunk
        if (chunk.error) { yield { type: 'error', message: chunk.error.message ?? 'the model failed', retryable: false }; return }
        for (const choice of chunk.choices ?? []) {
          const delta = choice.delta ?? {}
          const reasoning = delta.reasoning_content ?? delta.reasoning
          if (reasoning) { yield { type: 'thinking', delta: reasoning } }
          if (delta.content) { yield { type: 'text', delta: delta.content } }
          for (const piece of delta.tool_calls ?? []) {
            const index = piece.index ?? 0
            const call = calls.get(index) ?? { name: '', args: '' }
            if (piece.id) { call.id = piece.id }
            if (piece.function?.name) { call.name += piece.function.name }
            if (piece.function?.arguments) { call.args += piece.function.arguments }
            calls.set(index, call)
          }
          if (choice.finish_reason) { finish = choice.finish_reason }
        }
        if (chunk.usage) {
          yield { type: 'usage', inputTokens: chunk.usage.prompt_tokens, outputTokens: chunk.usage.completion_tokens, cachedTokens: chunk.usage.prompt_tokens_details?.cached_tokens }
        }
      }
    } catch (err) {
      if (!signal.aborted) { yield { type: 'error', message: `The answer broke off: ${(err as Error).message}`, retryable: true } }
      return
    }
    for (const [index, call] of [...calls.entries()].sort((a, b) => a[0] - b[0])) {
      yield { type: 'tool_call', callId: call.id ?? `call-${index}`, name: call.name, arguments: parseArguments(call.args) }
    }
    yield { type: 'done', reason: calls.size ? 'tool_calls' : finish === 'length' ? 'length' : 'stop' }
  }
}

export const listOpenAiModels = async (fetcher: Fetch, baseUrl: string, headers: Record<string, string> = {}): Promise<string[]> => {
  const response = await fetcher(`${baseUrl.replace(/\/$/, '')}/models`, { headers })
  if (!response.ok) { throw new Error(await failure(response)) }
  const body = await response.json() as { data?: Array<{ id?: string }> }
  return (body.data ?? []).map((model) => model.id ?? '').filter(Boolean)
}
