import { ContextRequest, Message, MessageSchema } from '../../contract'
import { CloseFeed, FeedSend } from '../domain/IFeedContext'
import { logger } from '../lib/logger'
import FeedSubscription from './FeedSubscription'
import GraphState, { GraphCheck, GraphLimits } from './GraphState'

export const MAX_FEEDS_PER_SESSION: number = 4

export interface SessionTransport {
  emit(event: string, payload: unknown): void
  // Sends an event the viewer's page answers; rejects when it does not answer in time.
  request?(event: string, payload: unknown, timeoutMs: number): Promise<unknown>
}

export type SessionObserver = (event: string, payload: any) => void

export interface FeedSources {
  openFeed(request: ContextRequest, send: FeedSend): CloseFeed | Promise<CloseFeed>
}

/**
 * Session
 *
 * @description One viewer's server-side state: their open feeds, the seq of each, and the graph each feed has
 *              sent. Everything it sends goes to that viewer's transport only.
 */

export default class Session {

  readonly id             : string

  private _transport      : SessionTransport

  private _feeds          : Map<string, FeedSubscription>   = new Map()

  private _graphLimits    : GraphLimits | undefined

  private _observers      : Set<SessionObserver>            = new Set()

  private _agentControl   : boolean                         = false

  constructor(id: string, transport: SessionTransport, graphLimits?: GraphLimits) {
    this.id           = id
    this._transport   = transport
    this._graphLimits = graphLimits
  }

  get agentControl(): boolean { return this._agentControl }

  // Only the viewer's own page can turn this on, so an agent acts only on sessions whose viewer agreed.
  allowAgentControl(allow: boolean): void { this._agentControl = allow }

  // Everything the session sends to its viewer, also seen by observers such as the agent control service.
  send(event: string, payload: unknown): void {
    this._transport.emit(event, payload)
    this._observers.forEach((observer) => observer(event, payload))
  }

  observe(observer: SessionObserver): () => void {
    this._observers.add(observer)
    return (): void => { this._observers.delete(observer) }
  }

  ask(event: string, payload: unknown, timeoutMs: number): Promise<unknown> {
    if (!this._transport.request) { return Promise.reject(new Error('this session cannot answer requests')) }
    return this._transport.request(event, payload, timeoutMs)
  }

  get openFeeds(): FeedSubscription[] { return [...this._feeds.values()].filter((sub) => sub.isOpen) }

  private _open(request: ContextRequest): FeedSubscription | undefined {

    if (this.openFeeds.length >= MAX_FEEDS_PER_SESSION) {
      this.send('error', { message: `At most ${MAX_FEEDS_PER_SESSION} open feeds per session` })
      return undefined
    }

    const sub = new FeedSubscription({ oracleId: request.collection, contextId: request.context }, request.params || {}, this._graphLimits)
    this._feeds.set(sub.feed, sub)
    this.send('feedOpened', { feed: sub.feed, requestId: request.requestId, collection: request.collection, context: request.context })
    return sub
  }

  private _fail(sub: FeedSubscription, reason: string): void {
    if (!sub.isOpen) { return }
    sub.end('failed')
    this._feeds.delete(sub.feed)
    this.send('feedFailed', { feed: sub.feed, reason })
  }

  private static _apply(graph: GraphState, message: Message): GraphCheck {
    switch (message.type) {
      case 'snapshot': return graph.applySnapshot(message.graph)
      case 'delta': return graph.applyDelta(message.delta)
      case 'activity': return graph.checkActivity(message.activity)
      default: return { ok: true }
    }
  }

  // The session owns feed ids and seqs: whatever a source stamps on its messages is replaced before they are validated and sent.
  // A rejected message changes neither the feed's graph nor its seq, so the viewer's seqs stay contiguous.
  async openFeed(request: ContextRequest, sources: FeedSources): Promise<FeedSubscription | undefined> {

    const sub = this._open(request)
    if (!sub) { return undefined }

    const send: FeedSend = (message: Message): void => {
      if (!sub.isOpen) { return }
      const checked = MessageSchema.safeParse({ ...message, feed: sub.feed, seq: sub.seq + 1 })
      if (!checked.success) {
        logger.error({ feed: sub.feed, issues: checked.error.issues }, 'Session: a feed sent a message outside the contract')
        return
      }
      const applied = Session._apply(sub.graph, checked.data)
      if (!applied.ok) {
        logger.warn({ feed: sub.feed, type: checked.data.type, reason: applied.reason }, 'Session: a feed message was rejected')
        this.send('feedRejected', { feed: sub.feed, type: checked.data.type, reason: applied.reason })
        return
      }
      sub.nextSeq()
      sub.status = 'live'
      this.send('graphMessage', checked.data)
      if (checked.data.type === 'complete') { sub.end('completed'); this._feeds.delete(sub.feed) }
      if (checked.data.type === 'error') { this._fail(sub, checked.data.message) }
    }

    try {
      sub.attachClose(await sources.openFeed(request, send))
    } catch (err) {
      this._fail(sub, (err as Error).message)
      return undefined
    }

    return sub
  }

  closeFeed(feed: string): void {
    const sub = this._feeds.get(feed)
    sub?.end('closed')
    this._feeds.delete(feed)
    this.send('feedClosed', { feed })
  }

  closeAll(): void {
    ;[...this._feeds.keys()].forEach((feed) => this.closeFeed(feed))
  }
}
