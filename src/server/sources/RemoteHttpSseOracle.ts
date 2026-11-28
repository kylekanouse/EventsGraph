import {
  ActivityV2, CONTRACT_VERSION, LinkV2, Manifest, ManifestContext, ManifestSchema, Message, NodeV2, checkParams,
  createV2Schemas,
} from '../../contract'
import IEventsGraphCollection from '../domain/IEventsGraphCollection'
import IEventsGraphCollectionContext from '../domain/IEventsGraphCollectionContext'
import IEventsGraphCollectionContextRequest from '../domain/IEventsGraphCollectionContextRequest'
import IEventsGraphCollectionContextResponse from '../domain/IEventsGraphCollectionContextResponse'
import IUpdateGraphDataCallback from '../domain/IUpdateGraphDataCallback'
import { CloseFeed, FeedSend } from '../domain/IFeedContext'
import { logger } from '../lib/logger'
import { RemoteSourceConfig } from './config'
import { SseParser } from './sse'

// A source that keeps sending invalid messages is given up on rather than logged forever.
const MAX_INVALID_MESSAGES: number = 20

const MAX_RECONNECT_DELAY_MS: number = 10000

const { Message: MessageSchema } = createV2Schemas()

type Attrs = NodeV2['attrs']

export interface RemoteDeps {
  fetch: typeof fetch
  env: Record<string, string | undefined>
}

const defaultDeps: RemoteDeps = { fetch: (input, init) => fetch(input, init), env: process.env }

const pick = (attrs: Attrs, allowed: string[] | undefined): Attrs => {
  if (!attrs || !allowed?.length) { return undefined }
  const out = Object.fromEntries(Object.entries(attrs).filter(([key]) => allowed.includes(key)))
  return Object.keys(out).length ? out : undefined
}

const withAttrs = <T extends { attrs?: Attrs }>(entity: T, allowed: string[] | undefined): T => {
  const { attrs, ...rest } = entity
  const kept = pick(attrs, allowed)
  return (kept ? { ...rest, attrs: kept } : rest) as T
}

const readText = async (response: Response, maxBytes: number): Promise<string> => {
  const reader = response.body?.getReader()
  if (!reader) { return '' }
  const decoder = new TextDecoder()
  let size = 0, text = ''
  for (;;) {
    const { done, value } = await reader.read()
    if (done) { break }
    size += value.byteLength
    if (size > maxBytes) { await reader.cancel(); throw new Error(`response larger than ${maxBytes} bytes`) }
    text += decoder.decode(value, { stream: true })
  }
  return text + decoder.decode()
}

/**
 * RemoteHttpSseOracle
 *
 * @description An oracle in another process, spoken to over HTTP and server-sent events (the remote source protocol).
 *              The anti-corruption layer for remote sources: it validates every message, keeps only allowed attrs,
 *              drops out-of-order and excess messages, and resumes a dropped feed from its last seq.
 */

export default class RemoteHttpSseOracle implements IEventsGraphCollection {

  readonly config         : RemoteSourceConfig

  private _deps           : RemoteDeps

  private _manifest       : Manifest | undefined

  private _lastError      : string | undefined

  private _lastRefreshAt  : number                  = 0

  constructor(config: RemoteSourceConfig, deps: RemoteDeps = defaultDeps) {
    this.config = config
    this._deps  = deps
  }

  get lastError(): string | undefined { return this._lastError }

  get lastRefreshAt(): number { return this._lastRefreshAt }

  /**
   * ########################################################## PRIVATE
   */

  private _url(path: string): string { return this.config.baseUrl.replace(/\/+$/, '') + path }

  private _headers(extra: Record<string, string> = {}): Record<string, string> {
    const token = this.config.authTokenEnv ? this._deps.env[this.config.authTokenEnv] : undefined
    return token ? { ...extra, Authorization: `Bearer ${token}` } : extra
  }

  // The timeout covers getting a response; the caller's signal stays linked for as long as the body is read, so
  // aborting it drops the connection.
  private async _fetch(path: string, init: RequestInit, signal?: AbortSignal): Promise<Response> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.config.timeoutMs)
    if (signal?.aborted) { controller.abort() }
    signal?.addEventListener('abort', () => controller.abort(), { once: true })
    try {
      return await this._deps.fetch(this._url(path), { ...init, signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  }

  private _context(id: string): ManifestContext | undefined {
    return this._manifest?.contexts.find((context) => context.id === id)
  }

  private _filter(message: Message): Message {
    const policy = this.config.fieldPolicy
    switch (message.type) {
      case 'snapshot':
        return {
          ...message,
          graph: {
            nodes: message.graph.nodes.map((node) => withAttrs<NodeV2>(node, policy.node)),
            links: message.graph.links.map((link) => withAttrs<LinkV2>(link, policy.link)),
          },
        }
      case 'delta':
        return {
          ...message,
          delta: {
            ...message.delta,
            upsertNodes: message.delta.upsertNodes?.map((node) => withAttrs<NodeV2>(node, policy.node)),
            upsertLinks: message.delta.upsertLinks?.map((link) => withAttrs<LinkV2>(link, policy.link)),
          },
        }
      case 'activity':
        return { ...message, activity: withAttrs<ActivityV2>(message.activity, policy.activity) }
      default:
        return message
    }
  }

  private _errorMessage(code: string, text: string): Message {
    return { contractVersion: CONTRACT_VERSION, feed: this.config.id, seq: 0, type: 'error', code, message: text }
  }

  private async _query(contextId: string, params: Record<string, unknown>, send: FeedSend, signal: AbortSignal): Promise<void> {

    const response = await this._fetch(`/eventsgraph/v2/contexts/${encodeURIComponent(contextId)}/query`, {
      method: 'POST',
      headers: this._headers({ 'Content-Type': 'application/json', Accept: 'application/json' }),
      body: JSON.stringify(params),
    }, signal)

    if (!response.ok) { throw new Error(`query answered ${response.status}`) }

    const checked = MessageSchema.safeParse(JSON.parse(await readText(response, this.config.maxMessageBytes)))
    if (!checked.success || checked.data.type !== 'snapshot') { throw new Error('query did not answer with a valid snapshot') }

    send(this._filter(checked.data))
    send({ contractVersion: CONTRACT_VERSION, feed: this.config.id, seq: 0, type: 'complete' })
  }

  private _feed(contextId: string, params: Record<string, unknown>, send: FeedSend): CloseFeed {

    const config = this.config
    const path = `/eventsgraph/v2/contexts/${encodeURIComponent(contextId)}/feed?params=${encodeURIComponent(JSON.stringify(params))}`

    let closed = false,
        controller: AbortController | undefined,
        lastSeq: number | undefined,
        invalid = 0,
        dropped = 0,
        tokens = config.maxMessagesPerSecond,
        refilledAt = Date.now()

    const stop = (): void => { closed = true; controller?.abort() }

    const fail = (code: string, text: string): void => {
      if (closed) { return }
      stop()
      send(this._errorMessage(code, text))
    }

    const admit = (): boolean => {
      const now = Date.now()
      tokens = Math.min(config.maxMessagesPerSecond, tokens + (now - refilledAt) * config.maxMessagesPerSecond / 1000)
      refilledAt = now
      if (tokens < 1) { return false }
      tokens -= 1
      return true
    }

    const handle = (data: string): boolean => {

      let message: Message
      try {
        const checked = MessageSchema.safeParse(JSON.parse(data))
        if (!checked.success) { throw new Error(checked.error.issues.map((issue) => issue.message).join('; ')) }
        message = checked.data
      } catch (err) {
        logger.warn({ oracle: config.id, err: (err as Error).message }, 'remote source: invalid message dropped')
        if (++invalid > MAX_INVALID_MESSAGES) { fail('invalid-messages', 'The source keeps sending messages outside the contract') }
        return false
      }

      if (lastSeq !== undefined && message.seq <= lastSeq) { return false }
      lastSeq = message.seq

      if (!admit()) {
        if (dropped++ % 100 === 0) { logger.warn({ oracle: config.id, dropped }, 'remote source: over its message rate, dropping') }
        return false
      }

      send(this._filter(message))
      if (message.type === 'complete' || message.type === 'error') { stop() }
      return true
    }

    const connect = async (attempt: number): Promise<void> => {

      controller = new AbortController()
      const signal = controller.signal
      let idle: ReturnType<typeof setTimeout> | undefined
      const resetIdle = (): void => {
        if (idle) { clearTimeout(idle) }
        idle = setTimeout(() => controller?.abort(), config.idleTimeoutMs)
      }

      try {
        const response = await this._fetch(path, {
          method: 'GET',
          headers: this._headers({ Accept: 'text/event-stream', ...(lastSeq !== undefined ? { 'Last-Event-ID': String(lastSeq) } : {}) }),
        }, signal)

        if (!response.ok) { throw new Error(`feed answered ${response.status}`) }
        if (!(response.headers.get('content-type') || '').includes('text/event-stream')) { throw new Error('feed is not an event stream') }

        const reader = response.body?.getReader()
        if (!reader) { throw new Error('feed has no body') }

        const decoder = new TextDecoder(), parser = new SseParser(config.maxMessageBytes)
        resetIdle()

        for (;;) {
          const { done, value } = await reader.read()
          if (closed) { await reader.cancel().catch(() => {}); break }
          if (done) { break }
          resetIdle()
          for (const event of parser.push(decoder.decode(value, { stream: true }))) {
            if (handle(event.data)) { attempt = 0 }
            if (closed) { break }
          }
        }
      } catch (err) {
        if (!closed) { logger.warn({ oracle: config.id, err: (err as Error).message, attempt }, 'remote source: feed dropped') }
      } finally {
        if (idle) { clearTimeout(idle) }
      }

      if (closed) { return }

      if (attempt >= config.maxReconnects) {
        fail('source-unavailable', `The source dropped the feed and did not come back after ${config.maxReconnects} tries`)
        return
      }

      setTimeout(() => { if (!closed) { void connect(attempt + 1) } }, Math.min(MAX_RECONNECT_DELAY_MS, 500 * 2 ** attempt))
    }

    void connect(0)

    return stop
  }

  /**
   * ########################################################## PUBLIC
   */

  getID(): string { return this.config.id }

  isAvailable(): boolean { return this._manifest !== undefined }

  // The configured id and label stand in for the manifest's own, so ids stay unique across sources.
  async refresh(): Promise<boolean> {

    this._lastRefreshAt = Date.now()

    try {
      const response = await this._fetch('/eventsgraph/v2/manifest', { method: 'GET', headers: this._headers({ Accept: 'application/json' }) })
      if (!response.ok) { throw new Error(`manifest answered ${response.status}`) }
      const checked = ManifestSchema.safeParse(JSON.parse(await readText(response, this.config.maxMessageBytes)))
      if (!checked.success) { throw new Error('manifest outside the contract: ' + checked.error.issues.map((issue) => issue.message).join('; ')) }

      this._manifest = {
        ...checked.data,
        oracle: { ...checked.data.oracle, id: this.config.id, label: this.config.label || checked.data.oracle.label },
        contexts: checked.data.contexts.map((context) => ({ ...context, contractVersion: '2' as const })),
      }
      this._lastError = undefined
      return true
    } catch (err) {
      this._manifest = undefined
      this._lastError = (err as Error).message
      logger.warn({ oracle: this.config.id, err: this._lastError }, 'remote source: manifest unavailable')
      return false
    }
  }

  getManifest(): Manifest {
    return this._manifest || { contractVersion: CONTRACT_VERSION, oracle: { id: this.config.id, label: this.config.label || this.config.id }, contexts: [] }
  }

  getContextIDs(): string[] { return this.getManifest().contexts.map((context) => context.id) }

  getContexts(): IEventsGraphCollectionContext[] { return [] }

  findContextByID(): IEventsGraphCollectionContext | undefined { return undefined }

  async getData(_request: IEventsGraphCollectionContextRequest): Promise<IEventsGraphCollectionContextResponse> {
    throw new Error(`${this.config.id} speaks contract v2; open it as a feed`)
  }

  getDataStream(_request: IEventsGraphCollectionContextRequest, cb: IUpdateGraphDataCallback): void {
    cb(new Error(`${this.config.id} speaks contract v2; open it as a feed`))
  }

  // Parameters are checked against the context's schema here, so a browser cannot send a source anything else.
  async openFeed(request: IEventsGraphCollectionContextRequest, send: FeedSend): Promise<CloseFeed> {

    if (!this._manifest) { await this.refresh() }

    const context = this._context(request.context)
    if (!context) { throw new Error(`${this.config.id} has no context ${request.context}`) }

    const params = checkParams(context.params, request.params || {})
    if (!params.ok) { throw new Error(params.reason) }

    if (context.streamable) { return this._feed(context.id, params.params, send) }

    const controller = new AbortController()
    await this._query(context.id, params.params, send, controller.signal)
    return (): void => controller.abort()
  }
}
