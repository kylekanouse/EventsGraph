import { CONTRACT_VERSION, Message, OpenFeedAnswer, OpenFeedRequest, Payload } from '../../contract'
import { logger } from '../platform/logger'
import FeedSubscription from './FeedSubscription'
import GraphState, { GraphCheck, GraphLimits } from './GraphState'

export const MAX_FEEDS_PER_SESSION: number = 4

// The port the session opens feeds through: preparing refuses a request it cannot serve, and nothing is opened
// until the prepared feed is started. Payloads reaching the sink are already within the contract.
export interface FeedOpener {
  prepare(request: OpenFeedRequest): Promise<{ start(sink: (payload: Payload) => void): Promise<() => void> }>
}

export type SessionEvent =
  | { type: 'FeedOpened', feed: string, oracle: string, context: string, params: Record<string, unknown> }
  | { type: 'PayloadApplied', feed: string, message: Message }
  | { type: 'PayloadRejected', feed: string, messageType: Message['type'], reason: string }
  | { type: 'FeedEnded', feed: string, status: 'completed' | 'failed' | 'closed', reason?: string }

export type SessionListener = (event: SessionEvent) => void

// Sends an event the viewer's page answers; rejects when it does not answer in time.
export type AskPage = (event: string, payload: unknown, timeoutMs: number) => Promise<unknown>

export interface SessionOptions {
  ask?: AskPage
  graphLimits?: GraphLimits
}

/**
 * Session
 *
 * @description One viewer's server-side state: their open feeds, the seq of each, the graph each feed has sent,
 *              and whether they allow agent control. It reports what happens as domain events; transports and
 *              agent control subscribe to them.
 */

export default class Session {

  readonly id             : string

  private _feeds          : Map<string, FeedSubscription>   = new Map()

  private _listeners      : Set<SessionListener>            = new Set()

  private _options        : SessionOptions

  private _agentControl   : boolean                         = false

  constructor(id: string, options: SessionOptions = {}) {
    this.id       = id
    this._options = options
  }

  get agentControl(): boolean { return this._agentControl }

  // Only the viewer's own page can turn this on, so an agent acts only on sessions whose viewer agreed.
  allowAgentControl(allow: boolean): void { this._agentControl = allow }

  on(listener: SessionListener): () => void {
    this._listeners.add(listener)
    return (): void => { this._listeners.delete(listener) }
  }

  private _emit(event: SessionEvent): void {
    this._listeners.forEach((listener) => listener(event))
  }

  ask(event: string, payload: unknown, timeoutMs: number): Promise<unknown> {
    if (!this._options.ask) { return Promise.reject(new Error('this session cannot answer requests')) }
    return this._options.ask(event, payload, timeoutMs)
  }

  get openFeeds(): FeedSubscription[] { return [...this._feeds.values()].filter((sub) => sub.isOpen) }

  private _end(sub: FeedSubscription, status: 'completed' | 'failed' | 'closed', reason?: string): void {
    if (!sub.isOpen) { return }
    sub.end(status)
    this._feeds.delete(sub.feed)
    this._emit({ type: 'FeedEnded', feed: sub.feed, status, ...(reason !== undefined ? { reason } : {}) })
  }

  private static _apply(graph: GraphState, message: Message): GraphCheck {
    switch (message.type) {
      case 'snapshot': return graph.applySnapshot(message.graph)
      case 'delta': return graph.applyDelta(message.delta)
      case 'activity': return graph.checkActivity(message.activity)
      default: return { ok: true }
    }
  }

  // `answer` is called once: with a refusal, or with the feed id once the subscription exists and before the source
  // is started, so a transport can acknowledge the open before the feed's first message.
  // The session owns feed ids and seqs. A rejected payload changes neither the feed's graph nor its seq.
  async open(request: OpenFeedRequest, opener: FeedOpener, answer: (result: OpenFeedAnswer) => void = () => {}): Promise<FeedSubscription | undefined> {

    if (this.openFeeds.length >= MAX_FEEDS_PER_SESSION) {
      answer({ ok: false, reason: `At most ${MAX_FEEDS_PER_SESSION} open feeds per session` })
      return undefined
    }

    let prepared: Awaited<ReturnType<FeedOpener['prepare']>>
    try {
      prepared = await opener.prepare(request)
    } catch (err) {
      answer({ ok: false, reason: (err as Error).message })
      return undefined
    }

    const sub = new FeedSubscription({ oracleId: request.oracle, contextId: request.context }, request.params, this._options.graphLimits)
    this._feeds.set(sub.feed, sub)
    answer({ ok: true, feed: sub.feed })
    this._emit({ type: 'FeedOpened', feed: sub.feed, oracle: request.oracle, context: request.context, params: request.params })

    const sink = (payload: Payload): void => {
      if (!sub.isOpen) { return }
      const message = { ...payload, contractVersion: CONTRACT_VERSION, feed: sub.feed, seq: sub.seq + 1 } as Message
      const applied = Session._apply(sub.graph, message)
      if (!applied.ok) {
        logger.warn({ feed: sub.feed, type: message.type, reason: applied.reason }, 'Session: a feed message was rejected')
        this._emit({ type: 'PayloadRejected', feed: sub.feed, messageType: message.type, reason: applied.reason })
        return
      }
      sub.nextSeq()
      sub.status = 'live'
      this._emit({ type: 'PayloadApplied', feed: sub.feed, message })
      if (message.type === 'complete') { this._end(sub, 'completed') }
      if (message.type === 'error') { this._end(sub, 'failed', message.message) }
    }

    try {
      sub.attachClose(await prepared.start(sink))
    } catch (err) {
      this._end(sub, 'failed', (err as Error).message)
      return undefined
    }

    return sub
  }

  closeFeed(feed: string): boolean {
    const sub = this._feeds.get(feed)
    if (!sub) { return false }
    this._end(sub, 'closed')
    return true
  }

  closeAll(): string[] {
    const open = [...this._feeds.keys()]
    open.forEach((feed) => this.closeFeed(feed))
    return open
  }
}
