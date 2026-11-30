import { ASSISTANT_EVENTS, AssistantAnswer, AssistantChunk, AssistantOffer, ModelCapabilities, ModelEvent, ModelRequest } from '../../contract/assistant'
import type { ModelPort, ProviderOption } from '../viewmodel/assistant/ports'

// The part of the viewer's socket the proxy needs.
export interface SocketLike {
  emit(event: string, ...args: unknown[]): unknown
  on(event: string, listener: (...args: any[]) => void): unknown
  off(event: string, listener: (...args: any[]) => void): unknown
}

const ask = <T>(socket: SocketLike, event: string, payload: unknown, timeoutMs: number): Promise<T> => new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('the server did not answer')), timeoutMs)
  socket.emit(event, payload, (answer: T) => { clearTimeout(timer); resolve(answer) })
})

const OFFER_TIMEOUT_MS: number = 5000

/**
 * ProxyModel
 *
 * @description The model the Events Graph server offers, reached over the viewer's own socket: the server forwards
 *              each call to the model its operator configured and streams the events back. No credential is sent.
 */

export default class ProxyModel implements ModelPort {

  readonly id: string

  private _socket: SocketLike

  private _capabilities: ModelCapabilities | undefined

  private _calls: number = 0

  constructor(socket: SocketLike, model: string, capabilities?: ModelCapabilities) {
    this._socket = socket
    this.id = `proxy:${model}`
    this._capabilities = capabilities
  }

  async capabilities(): Promise<ModelCapabilities> { return this._capabilities ?? { tools: true, thinking: false, vision: false } }

  async *stream(request: ModelRequest, signal: AbortSignal): AsyncGenerator<ModelEvent> {
    const call = `c${Date.now().toString(36)}${++this._calls}`
    const queue: ModelEvent[] = []
    let wake: (() => void) | undefined
    let ended = false
    const push = (event: ModelEvent): void => {
      queue.push(event)
      if (event.type === 'done' || event.type === 'error') { ended = true }
      wake?.()
    }
    const onChunk = (chunk: AssistantChunk): void => { if (chunk?.call === call) { push(chunk.event) } }
    const onAbort = (): void => { this._socket.emit(ASSISTANT_EVENTS.cancel, { call }, () => {}); ended = true; wake?.() }
    this._socket.on(ASSISTANT_EVENTS.chunk, onChunk)
    signal.addEventListener('abort', onAbort, { once: true })
    try {
      let answer: AssistantAnswer
      try {
        answer = await ask<AssistantAnswer>(this._socket, ASSISTANT_EVENTS.model, { call, request }, OFFER_TIMEOUT_MS)
      } catch (err) {
        yield { type: 'error', message: (err as Error).message, retryable: true }
        return
      }
      if (!answer.ok) { yield { type: 'error', message: `the server refused: ${answer.reason}`, retryable: false }; return }
      for (;;) {
        while (queue.length) {
          const event = queue.shift() as ModelEvent
          yield event
          if (event.type === 'done' || event.type === 'error') { return }
        }
        if (ended || signal.aborted) { return }
        await new Promise<void>((resolve) => { wake = resolve })
        wake = undefined
      }
    } finally {
      this._socket.off(ASSISTANT_EVENTS.chunk, onChunk)
      signal.removeEventListener('abort', onAbort)
    }
  }
}

const DISCLOSURE = 'Your questions and the scene go to this Events Graph server, and on to the model its operator set up. No key of yours is sent.'

// The server's model as a provider: offered only when the server says it has one.
export const proxyProvider = (socket: SocketLike) => ({
  list: async (): Promise<ProviderOption[]> => {
    let offer: AssistantOffer
    try { offer = await ask<AssistantOffer>(socket, ASSISTANT_EVENTS.offer, {}, OFFER_TIMEOUT_MS) } catch { return [] }
    if (!offer.offered) { return [] }
    return [{ id: `proxy:${offer.model}`, available: offer.capabilities ? offer.capabilities.tools : true, ...(offer.capabilities && !offer.capabilities.tools ? { reason: `${offer.model} does not declare tool support` } : {}), connection: { provider: 'proxy', providerLabel: 'This server', model: offer.model, reach: 'server' as const, disclosure: DISCLOSURE } }]
  },
  port: (option: ProviderOption): ModelPort | undefined => option.connection.provider === 'proxy' ? new ProxyModel(socket, option.connection.model) : undefined,
})
