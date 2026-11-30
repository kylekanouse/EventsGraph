import { AssistantAnswer, AssistantModelCall, AssistantOffer, ModelCapabilities, ModelEvent } from '../../contract/assistant'
import OllamaModel from '../../models/ollama'
import OpenAiCompatibleModel from '../../models/openaiCompatible'
import { Fetch, ModelStream } from '../../models/stream'
import { logger } from '../platform/logger'
import { ModelProxyConfig } from './config'

export interface ProxyLimits {
  callsPerMinute: number
  timeoutMs: number
  // Characters of text, thinking and tool arguments one call may stream back.
  outputChars: number
}

export const PROXY_LIMITS: ProxyLimits = { callsPerMinute: 30, timeoutMs: 180000, outputChars: 64000 }

interface Running {
  call: string
  abort: AbortController
}

/**
 * ModelProxy
 *
 * @description Carries model calls from viewers to the one model the operator configured, so a headset or a page
 *              that cannot reach a local model can still use it. One call at a time per session, a rate per session,
 *              a time limit and an output limit. Message text is never logged.
 */

export default class ModelProxy {

  private _config   : ModelProxyConfig

  private _model    : ModelStream

  private _limits   : ProxyLimits

  private _now      : () => number

  private _running  : Map<string, Running>  = new Map()

  private _recent   : Map<string, number[]> = new Map()

  private _capabilities : ModelCapabilities | undefined

  constructor(config: ModelProxyConfig, deps: { fetch?: Fetch, limits?: Partial<ProxyLimits>, now?: () => number } = {}) {
    this._config = config
    this._limits = { ...PROXY_LIMITS, ...deps.limits }
    this._now = deps.now ?? Date.now
    this._model = config.api === 'ollama'
      ? new OllamaModel({ baseUrl: config.url, model: config.model, fetch: deps.fetch })
      : new OpenAiCompatibleModel({ id: `proxy:${config.model}`, baseUrl: config.url, model: config.model, fetch: deps.fetch, credential: () => config.key })
  }

  async offer(): Promise<AssistantOffer> {
    if (!this._capabilities) {
      try { this._capabilities = await this._model.capabilities() } catch { /* offered without capabilities */ }
    }
    return { offered: true, model: this._config.model, ...(this._capabilities ? { capabilities: this._capabilities } : {}) }
  }

  private _admit(session: string): string | undefined {
    if (this._running.has(session)) { return 'one model call at a time' }
    const now = this._now()
    const recent = (this._recent.get(session) ?? []).filter((at) => now - at < 60000)
    if (recent.length >= this._limits.callsPerMinute) { return `at most ${this._limits.callsPerMinute} model calls a minute` }
    recent.push(now)
    this._recent.set(session, recent)
    return undefined
  }

  // Answers at once whether the call was taken; its events follow through `emit`, ending with done or error.
  start(session: string, { call, request }: AssistantModelCall, emit: (event: ModelEvent) => void): AssistantAnswer {
    const refused = this._admit(session)
    if (refused) { return { ok: false, reason: refused } }
    const abort = new AbortController()
    this._running.set(session, { call, abort })
    const timer = setTimeout(() => abort.abort(), this._limits.timeoutMs)
    const started = this._now()
    const capped = { ...request, options: { ...request.options, maxTokens: Math.min(request.options.maxTokens, this._config.maxOutputTokens) } }

    // The slot is freed before the last event goes out, so a viewer may ask again as soon as it hears the end.
    const finish = (event: ModelEvent): void => {
      if (this._running.get(session)?.call === call) { this._running.delete(session) }
      emit(event)
    }

    void (async () => {
      let chars = 0, outcome = 'ok'
      const usage: { inputTokens?: number, outputTokens?: number } = {}
      try {
        for await (const event of this._model.stream(capped, abort.signal)) {
          if (event.type === 'text' || event.type === 'thinking') { chars += event.delta.length }
          if (event.type === 'tool_call') { chars += JSON.stringify(event.arguments ?? '').length }
          if (event.type === 'usage') { Object.assign(usage, { inputTokens: event.inputTokens, outputTokens: event.outputTokens }) }
          if (event.type === 'error') { outcome = 'failed' }
          if (chars > this._limits.outputChars) {
            outcome = 'too long'
            abort.abort()
            finish({ type: 'error', message: 'the answer went over the server\'s output limit', retryable: false })
            return
          }
          if (event.type === 'done' || event.type === 'error') { finish(event) } else { emit(event) }
        }
        if (abort.signal.aborted) {
          outcome = 'stopped'
          finish({ type: 'error', message: this._now() - started >= this._limits.timeoutMs ? 'the model took too long' : 'cancelled', retryable: false })
        }
      } catch (err) {
        outcome = 'failed'
        finish({ type: 'error', message: `the server's model failed: ${(err as Error).message}`, retryable: true })
      } finally {
        clearTimeout(timer)
        if (this._running.get(session)?.call === call) { this._running.delete(session) }
        logger.info({ assistant: 'model', session, call, model: this._config.model, ...usage, outcome, ms: this._now() - started }, 'assistant model call')
      }
    })()
    return { ok: true }
  }

  cancel(session: string, call: string): void {
    const running = this._running.get(session)
    if (running?.call === call) { running.abort.abort() }
  }

  release(session: string): void {
    this._running.get(session)?.abort.abort()
    this._running.delete(session)
    this._recent.delete(session)
  }
}
