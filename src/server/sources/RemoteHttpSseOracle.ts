import { Link, ManifestContext, Node, SourceManifestSchema, SourceManifest, Intent, SourceIntentRequest } from '../../contract'
import { logger } from '../platform/logger'
import { RemoteSourceConfig } from './config'
import { Close, OracleAdapter, PayloadSink, Subscriber } from './OracleAdapter'
import { SseParser } from './sse'

const MAX_RECONNECT_DELAY_MS: number = 10000

// The remote protocol carries whole messages, so each feed can resume from its cursor; the envelope stays here.
const toPayload = (data: unknown): { cursor?: number, payload: unknown } => {
  if (!data || typeof data !== 'object') { return { payload: data } }
  const { contractVersion: _version, feed: _feed, seq, ...payload } = data as Record<string, unknown>
  return { cursor: typeof seq === 'number' ? seq : undefined, payload }
}

export interface RemoteDeps {
  fetch: typeof fetch
  env: Record<string, string | undefined>
}

const defaultDeps: RemoteDeps = { fetch: (input, init) => fetch(input, init), env: process.env }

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
 *              Translates the protocol: reads the manifest, follows SSE feeds, drops out-of-order messages and
 *              resumes a dropped feed from its cursor. The feed boundary checks what it passes on.
 */

export default class RemoteHttpSseOracle implements OracleAdapter {

  readonly id             : string

  readonly config         : RemoteSourceConfig

  private _deps           : RemoteDeps

  private _manifest       : SourceManifest | undefined

  private _lastError      : string | undefined

  constructor(config: RemoteSourceConfig, deps: RemoteDeps = defaultDeps) {
    this.id     = config.id
    this.config = config
    this._deps  = deps
  }

  get lastError(): string | undefined { return this._lastError }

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

  private async _query(contextId: string, params: Record<string, unknown>, sink: PayloadSink, signal: AbortSignal): Promise<void> {

    const response = await this._fetch(`/eventsgraph/v2/contexts/${encodeURIComponent(contextId)}/query`, {
      method: 'POST',
      headers: this._headers({ 'Content-Type': 'application/json', Accept: 'application/json' }),
      body: JSON.stringify(params),
    }, signal)

    if (!response.ok) { throw new Error(`query answered ${response.status}`) }

    const { payload } = toPayload(JSON.parse(await readText(response, this.config.maxMessageBytes)))
    if ((payload as { type?: unknown })?.type !== 'snapshot') { throw new Error('query did not answer with a snapshot') }

    sink(payload)
    sink({ type: 'complete' })
  }

  // POST {baseUrl}/eventsgraph/v2/contexts/{context}/actions/{intent}: the source protocol keeps its path, so a source
  // on any version answers. The path is built from configuration and ids
  // only, never from a URL a browser supplied.
  async run(context: ManifestContext, intent: Intent, target: Node | Link | undefined, params: Record<string, unknown>, subscriber?: Subscriber): Promise<unknown> {
    const ref: SourceIntentRequest['target'] = target === undefined ? { scene: true } : 'id' in target ? { node: target.id } : { link: { source: target.source, target: target.target } }
    const response = await this._fetch(`/eventsgraph/v2/contexts/${encodeURIComponent(context.id)}/actions/${encodeURIComponent(intent.intent)}`, {
      method: 'POST',
      // Who asked, so a source may answer an assistant more briefly or refuse an agent; never which session or feed.
      headers: this._headers({
        'Content-Type': 'application/json', Accept: 'application/json',
        ...(subscriber?.by ? { 'EventsGraph-Caller': subscriber.by } : {}),
        ...(subscriber?.idempotencyKey ? { 'Idempotency-Key': subscriber.idempotencyKey } : {}),
      }),
      body: JSON.stringify({ target: ref, params } satisfies SourceIntentRequest),
    }, subscriber?.signal)
    if (!response.ok) { throw new Error(`${intent.intent} answered ${response.status}`) }
    return JSON.parse(await readText(response, this.config.maxMessageBytes))
  }

  private _feed(contextId: string, params: Record<string, unknown>, sink: PayloadSink): Close {

    const config = this.config
    const path = `/eventsgraph/v2/contexts/${encodeURIComponent(contextId)}/feed?params=${encodeURIComponent(JSON.stringify(params))}`

    let closed = false,
        controller: AbortController | undefined,
        cursor: number | undefined

    const stop = (): void => { closed = true; controller?.abort() }

    const fail = (code: string, text: string): void => {
      if (closed) { return }
      stop()
      sink({ type: 'error', code, message: text })
    }

    // Unparseable data goes on as it is, so the boundary counts it against the source.
    const handle = (data: string): boolean => {

      let parsed: { cursor?: number, payload: unknown }
      try { parsed = toPayload(JSON.parse(data)) } catch { sink(data); return false }

      if (parsed.cursor !== undefined) {
        if (cursor !== undefined && parsed.cursor <= cursor) { return false }
        cursor = parsed.cursor
      }

      sink(parsed.payload)
      const type = (parsed.payload as { type?: unknown })?.type
      if (type === 'complete' || type === 'error') { stop() }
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
          headers: this._headers({ Accept: 'text/event-stream', ...(cursor !== undefined ? { 'Last-Event-ID': String(cursor) } : {}) }),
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

  manifest(): SourceManifest | undefined { return this._manifest }

  // The configured id and label stand in for the manifest's own, so ids stay unique across sources.
  async refresh(): Promise<boolean> {

    try {
      const response = await this._fetch('/eventsgraph/v2/manifest', { method: 'GET', headers: this._headers({ Accept: 'application/json' }) })
      if (!response.ok) { throw new Error(`manifest answered ${response.status}`) }
      const checked = SourceManifestSchema.safeParse(JSON.parse(await readText(response, this.config.maxMessageBytes)))
      if (!checked.success) { throw new Error('manifest outside the contract: ' + checked.error.issues.map((issue) => issue.message).join('; ')) }

      this._manifest = {
        ...checked.data,
        oracle: { ...checked.data.oracle, id: this.config.id, label: this.config.label || checked.data.oracle.label },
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

  async open(context: ManifestContext, params: Record<string, unknown>, sink: PayloadSink): Promise<Close> {

    if (context.streamable) { return this._feed(context.id, params, sink) }

    const controller = new AbortController()
    await this._query(context.id, params, sink, controller.signal)
    return (): void => controller.abort()
  }
}
