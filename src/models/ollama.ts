import type { ChatMessage, ModelCapabilities, ModelEvent, ModelRequest } from '../contract/assistant'
import { Fetch, ModelStream, failure, ndjson } from './stream'

export const OLLAMA_URL: string = 'http://127.0.0.1:11434'

export interface OllamaOptions {
  baseUrl?: string
  model: string
  contextTokens?: number
  keepAlive?: string
  fetch?: Fetch
}

interface OllamaChunk {
  message?: { content?: string, thinking?: string, tool_calls?: Array<{ id?: string, function?: { name?: string, arguments?: unknown } }> }
  done?: boolean
  done_reason?: string
  prompt_eval_count?: number
  eval_count?: number
  error?: string
}

const CONTEXT_TOKENS: number = 16384

export const toOllamaMessages = (system: string, messages: ChatMessage[]): Array<Record<string, unknown>> => [
  { role: 'system', content: system },
  ...messages.map((message) => {
    if (message.role === 'tool') { return { role: 'tool', content: message.content, tool_name: message.name } }
    if (message.role === 'assistant' && message.toolCalls?.length) {
      return { role: 'assistant', content: message.content, tool_calls: message.toolCalls.map((call) => ({ function: { name: call.name, arguments: call.arguments } })) }
    }
    return { role: message.role, content: message.content }
  }),
]

const CHANNEL_NAME: string = 'thought\n'

const CHANNEL_END: string = '<channel|>'

/**
 * reasoningChannel
 *
 * @description Separates a Gemma model's reasoning from its answer when Ollama does not. With thinking off the model
 *              may still open its reasoning channel, and the channel's name then arrives as the first line of the
 *              answer, with or without the mark that ends the channel. Such an answer is held until the mark or the
 *              end; any other streams as it comes. Without the mark nothing says where reasoning stops, so the last
 *              paragraph is taken as the answer.
 */

// An unmarked channel can leave one or two stray Han characters against an answer in another script.
const STRAY: RegExp = /^\p{Script=Han}{1,2}(?=$|\[|\p{Script=Latin})/u

export const reasoningChannel = () => {

  let held = ''
  let state: 'start' | 'channel' | 'answer' = 'start'

  const text = (delta: string): ModelEvent[] => delta ? [{ type: 'text', delta }] : []

  const push = (delta: string): ModelEvent[] => {
    if (state === 'answer') { return text(delta) }
    held += delta
    if (state === 'start') {
      const opening = held
      held = held.trimStart()
      if (!held) { held = opening; return [] }
      if (held.length < CHANNEL_NAME.length && CHANNEL_NAME.startsWith(held)) { return [] }
      if (!held.startsWith(CHANNEL_NAME)) { state = 'answer'; return text(opening) }
      state = 'channel'
      held = held.slice(CHANNEL_NAME.length)
    }
    const end = held.indexOf(CHANNEL_END)
    if (end < 0) { return [] }
    state = 'answer'
    const reasoning = held.slice(0, end)
    return [...(reasoning ? [{ type: 'thinking' as const, delta: reasoning }] : []), ...text(held.slice(end + CHANNEL_END.length))]
  }

  const finish = (): ModelEvent[] => {
    const was = state
    state = 'answer'
    if (was === 'answer') { return [] }
    if (was === 'start') { return text(held) }
    const paragraphs = held.trim().split(/\n\s*\n/)
    const answer = (paragraphs.pop() ?? '').replace(STRAY, '')
    return [...(paragraphs.length ? [{ type: 'thinking' as const, delta: paragraphs.join('\n\n') }] : []), ...text(answer)]
  }

  return { push, finish }
}

/**
 * OllamaModel
 *
 * @description A model served by Ollama on the viewer's computer, through its native chat API with streamed NDJSON.
 *              Nothing leaves the computer.
 */

export default class OllamaModel implements ModelStream {

  readonly id: string

  private _url: string

  private _options: OllamaOptions

  private _fetch: Fetch

  private _calls: number = 0

  constructor(options: OllamaOptions) {
    this._options = options
    this._url = (options.baseUrl ?? OLLAMA_URL).replace(/\/$/, '')
    this._fetch = options.fetch ?? ((...args) => fetch(...args))
    this.id = `ollama:${options.model}`
  }

  async capabilities(): Promise<ModelCapabilities> {
    const shown = await showModel(this._fetch, this._url, this._options.model)
    return { tools: shown.capabilities.includes('tools'), thinking: shown.capabilities.includes('thinking'), vision: shown.capabilities.includes('vision'), ...(shown.contextTokens ? { contextTokens: shown.contextTokens } : {}) }
  }

  async *stream(request: ModelRequest, signal: AbortSignal): AsyncGenerator<ModelEvent> {
    let response: Response
    try {
      response = await this._fetch(`${this._url}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal,
        body: JSON.stringify({
          model: this._options.model,
          messages: toOllamaMessages(request.system, request.messages),
          tools: request.tools.map((tool) => ({ type: 'function', function: tool })),
          stream: true,
          think: request.options.thinking,
          keep_alive: this._options.keepAlive ?? '30m',
          options: { num_ctx: this._options.contextTokens ?? CONTEXT_TOKENS, num_predict: request.options.maxTokens, ...(request.options.temperature !== undefined ? { temperature: request.options.temperature } : {}) },
        }),
      })
    } catch (err) {
      if (signal.aborted) { return }
      yield { type: 'error', message: `Ollama did not answer at ${this._url}: ${(err as Error).message}`, retryable: true }
      return
    }
    if (!response.ok || !response.body) { yield { type: 'error', message: `Ollama refused the request (${await failure(response)})`, retryable: response.status >= 500 }; return }

    let calls = 0
    const channel = reasoningChannel()
    try {
      for await (const raw of ndjson(response.body, signal)) {
        const chunk = raw as OllamaChunk
        if (chunk.error) { yield { type: 'error', message: chunk.error, retryable: false }; return }
        if (chunk.message?.thinking) { yield { type: 'thinking', delta: chunk.message.thinking } }
        if (chunk.message?.content) { yield* channel.push(chunk.message.content) }
        for (const call of chunk.message?.tool_calls ?? []) {
          calls++
          yield { type: 'tool_call', callId: call.id || `call-${++this._calls}`, name: call.function?.name ?? '', arguments: call.function?.arguments ?? {} }
        }
        if (chunk.done) {
          yield* channel.finish()
          yield { type: 'usage', inputTokens: chunk.prompt_eval_count, outputTokens: chunk.eval_count }
          yield { type: 'done', reason: calls ? 'tool_calls' : chunk.done_reason === 'length' ? 'length' : 'stop' }
        }
      }
    } catch (err) {
      if (!signal.aborted) { yield { type: 'error', message: `Ollama's answer broke off: ${(err as Error).message}`, retryable: true } }
    }
  }
}

export interface ShownModel {
  capabilities: string[]
  contextTokens?: number
}

export const showModel = async (fetcher: Fetch, url: string, model: string): Promise<ShownModel> => {
  const response = await fetcher(`${url}/api/show`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model }) })
  if (!response.ok) { throw new Error(`Ollama could not describe ${model} (${await failure(response)})`) }
  const body = await response.json() as { capabilities?: unknown, model_info?: Record<string, unknown> }
  const context = Object.entries(body.model_info ?? {}).find(([key]) => key.endsWith('.context_length'))?.[1]
  return { capabilities: Array.isArray(body.capabilities) ? body.capabilities.filter((c): c is string => typeof c === 'string') : [], ...(typeof context === 'number' ? { contextTokens: context } : {}) }
}

export const listOllamaModels = async (fetcher: Fetch, url: string): Promise<string[]> => {
  const response = await fetcher(`${url}/api/tags`)
  if (!response.ok) { throw new Error(await failure(response)) }
  const body = await response.json() as { models?: Array<{ name?: string, model?: string }> }
  return (body.models ?? []).map((model) => model.model || model.name || '').filter(Boolean)
}
