import { randomUUID } from 'crypto'
import {
  ACTION_DEADLINE_MS, ActionCaller, ActionResult, CONTRACT_VERSION, FeedHealth, Link, Message, Node, OpenFeedAnswer, OpenFeedRequest, Payload, RunIntentAnswer, RunIntentRequest,
} from '../../contract'
import { logger } from '../platform/logger'
import FeedSubscription, { ContextRef } from './FeedSubscription'
import GraphState, { GraphCheck, GraphLimits } from './GraphState'
import { BoundaryEvent } from './FeedHealth'

export const MAX_FEEDS_PER_SESSION: number = 4

export const HEALTH_INTERVAL_MS: number = 1000

// The port the session opens feeds through: preparing refuses a request it cannot serve, and nothing is opened
// until the prepared feed is started. Payloads reaching the sink are already within the contract; the report
// tells the session what the boundary let through, refused or dropped.
export interface FeedOpener {
  prepare(request: OpenFeedRequest): Promise<{ start(sink: (payload: Payload) => void, report?: (event: BoundaryEvent) => void, subscriber?: { session: string, feed: string }): Promise<() => void> }>
}

export type { ActionCaller }

// The port intents run through, satisfied structurally by source integration: preparing checks the intent against
// the operator's policy and the source's declaration, and refuses by throwing; nothing runs until `run`.
export interface ActionRunner {
  prepareAction(context: ContextRef, request: RunIntentRequest, target: Node | Link | undefined, caller: { session: string, by: ActionCaller }): Promise<PreparedRun>
}

type PreparedRun = { effect: 'read' | 'write', confirm?: string, run(signal?: AbortSignal, options?: { idempotencyKey?: string }): Promise<ActionResult> }

// How long the page has to send a write's token back before the person must ask again.
export const CONFIRM_TTL_MS: number = 60000

interface PendingWrite {
  token: string
  idempotencyKey: string
  prepared: PreparedRun
  request: RunIntentRequest
  by: ActionCaller
  expiresAt: number
}

export const ACTION_LIMITS = { inFlight: 4, writesInFlight: 1, perSecond: 5 }

// The in-app assistant's own budget, so a busy assistant cannot use up the viewer's.
export const ASSISTANT_ACTION_LIMITS = { inFlight: 2, perSecond: 2 }

// Closing is never limited, so a viewer can always stop.
export const FEED_OPEN_LIMITS = { burst: 10, perSecond: 1 }

interface Bucket {
  tokens: number
  refill: number
}

interface ActionBudget extends Bucket {
  limits: { inFlight: number, perSecond: number }
  inFlight: number
}

const budget = (limits: { inFlight: number, perSecond: number }): ActionBudget => ({ limits, inFlight: 0, tokens: limits.perSecond, refill: Date.now() })

const take = (bucket: Bucket, capacity: number, perSecond: number): boolean => {
  const now = Date.now()
  bucket.tokens = Math.min(capacity, bucket.tokens + (now - bucket.refill) * perSecond / 1000)
  bucket.refill = now
  if (bucket.tokens < 1) { return false }
  bucket.tokens -= 1
  return true
}

export type SessionEvent =
  | { type: 'FeedOpened', feed: string, oracle: string, context: string, params: Record<string, unknown> }
  | { type: 'PayloadApplied', feed: string, message: Message }
  | { type: 'PayloadRejected', feed: string, messageType: Message['type'], reason: string }
  | { type: 'FeedEnded', feed: string, status: 'completed' | 'failed' | 'closed', reason?: string }
  | { type: 'FeedHealthChanged', feed: string, health: FeedHealth }
  | { type: 'IntentRun', feed: string, intent: string, effect: 'read' | 'write', outcome: 'ok' | 'refused' | 'failed', ms: number }

export type SessionListener = (event: SessionEvent) => void

// Sends an event the viewer's page answers; rejects when it does not answer in time.
export type AskPage = (event: string, payload: unknown, timeoutMs: number) => Promise<unknown>

export interface SessionOptions {
  ask?: AskPage
  graphLimits?: GraphLimits
  healthIntervalMs?: number
  actionDeadlineMs?: number
  confirmTtlMs?: number
  // Single-use confirmation tokens and idempotency keys.
  token?: () => string
  now?: () => number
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

  private _healthTimers   : Map<string, ReturnType<typeof setTimeout>> = new Map()

  private _budgets        : { shared: ActionBudget, assistant: ActionBudget } = { shared: budget(ACTION_LIMITS), assistant: budget(ASSISTANT_ACTION_LIMITS) }

  private _writesInFlight : number                          = 0

  private _pending        : PendingWrite | undefined

  private _opens          : Bucket                          = { tokens: FEED_OPEN_LIMITS.burst, refill: Date.now() }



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

  // Health is sent at most once per interval per feed, and only after something changed.
  private _healthChanged(sub: FeedSubscription): void {
    if (this._healthTimers.has(sub.feed) || !sub.isOpen) { return }
    const timer = setTimeout(() => {
      this._healthTimers.delete(sub.feed)
      if (sub.isOpen && sub.health.dirty) { this._emit({ type: 'FeedHealthChanged', feed: sub.feed, health: sub.health.read(sub.feed) }) }
    }, this._options.healthIntervalMs ?? HEALTH_INTERVAL_MS)
    timer.unref?.()
    this._healthTimers.set(sub.feed, timer)
  }

  private _end(sub: FeedSubscription, status: 'completed' | 'failed' | 'closed', reason?: string): void {
    if (!sub.isOpen) { return }
    clearTimeout(this._healthTimers.get(sub.feed))
    this._healthTimers.delete(sub.feed)
    sub.end(status)
    this._feeds.delete(sub.feed)
    this._emit({ type: 'FeedEnded', feed: sub.feed, status, ...(reason !== undefined ? { reason } : {}) })
  }

  private static _apply(graph: GraphState, message: Message): GraphCheck {
    switch (message.type) {
      case 'snapshot': return graph.applySnapshot(message.graph)
      case 'delta': return graph.applyDelta(message.delta, message.identity)
      case 'activity': return graph.checkActivity(message.activity)
      default: return { ok: true }
    }
  }

  // Every payload reaches the viewer this way, from the source or from an action: graph rules, seq, health.
  private _deliver(sub: FeedSubscription, payload: Payload): GraphCheck {
    if (!sub.isOpen) { return { ok: false, reason: 'the feed is closed' } }
    let message = { ...payload, contractVersion: CONTRACT_VERSION, feed: sub.feed, seq: sub.seq + 1 } as Message
    const applied = Session._apply(sub.graph, message)
    // Backlog activities naming nothing in the snapshot are dropped one by one; the snapshot still stands.
    if (applied.ok && message.type === 'snapshot' && message.activities) {
      const kept = message.activities.filter((activity) => sub.graph.checkActivity(activity).ok)
      for (let i = kept.length; i < message.activities.length; i++) { sub.health.boundary({ type: 'invalid', at: Date.now() }) }
      message = { ...message, activities: kept }
    }
    sub.health.outcome(applied.ok, (message as { at?: string }).at)
    this._healthChanged(sub)
    if (!applied.ok) {
      logger.warn({ feed: sub.feed, type: message.type, reason: applied.reason }, 'Session: a feed message was rejected')
      this._emit({ type: 'PayloadRejected', feed: sub.feed, messageType: message.type, reason: applied.reason })
      return applied
    }
    sub.nextSeq()
    sub.status = 'live'
    this._emit({ type: 'PayloadApplied', feed: sub.feed, message })
    if (message.type === 'complete') { this._end(sub, 'completed') }
    if (message.type === 'error') { this._end(sub, 'failed', message.message) }
    return applied
  }

  /**
   * runIntent
   *
   * @description Runs one intent for this session's viewer (or its agent) on an entity of an open feed. The target
   *              must be one the feed has sent, so nobody can probe ids a source never showed. A delta result goes
   *              through the same path as a feed payload, so the scene and this session's copy stay the same.
   */

  async runIntent(request: RunIntentRequest, runner: ActionRunner, answer: (result: RunIntentAnswer) => void = () => {}, by: ActionCaller = 'viewer'): Promise<void> {

    const started = Date.now()
    const sub = this._feeds.get(request.feed)
    const refuse = (reason: string): void => { answer({ ok: false, reason }) }

    if (!sub || !sub.isOpen) { refuse('that feed is not open in this session'); return }

    const target = 'node' in request.target ? sub.graph.node(request.target.node)
      : 'link' in request.target ? sub.graph.link(request.target.link.source, request.target.link.target) : undefined
    if (!('scene' in request.target) && !target) { refuse('the feed has sent no such node or link'); return }

    const spent = by === 'assistant' ? this._budgets.assistant : this._budgets.shared
    const who = by === 'assistant' ? 'assistant actions' : 'actions'
    if (spent.inFlight >= spent.limits.inFlight) { refuse(`at most ${spent.limits.inFlight} ${who} at a time`); return }
    if (!take(spent, spent.limits.perSecond, spent.limits.perSecond)) { refuse(`at most ${spent.limits.perSecond} ${who} a second`); return }

    let prepared: PreparedRun
    try {
      prepared = await runner.prepareAction(sub.context, request, target, { session: this.id, by })
    } catch (err) {
      this._emit({ type: 'IntentRun', feed: sub.feed, intent: request.intent, effect: 'read', outcome: 'refused', ms: Date.now() - started })
      refuse((err as Error).message)
      return
    }

    if (prepared.effect === 'write') {
      const token = this._token(), expiresAt = this._now() + (this._options.confirmTtlMs ?? CONFIRM_TTL_MS)
      // At most one write waits per session; asking for another replaces it.
      this._pending = { token, idempotencyKey: this._token(), prepared, request, by, expiresAt }
      answer({ ok: true, result: { type: 'confirm', token, text: prepared.confirm ?? request.intent, expiresAt: new Date(expiresAt).toISOString() } })
      return
    }

    await this._execute(sub, prepared, request, answer, spent, started)
  }

  /**
   * confirmIntent
   *
   * @description Runs the write this session's page was shown, once: the token must be the one it was given, still
   *              unexpired and unused, and no other write may be running. What runs is what was prepared; nothing in
   *              this request can change its target or params.
   */

  async confirmIntent(token: string, answer: (result: RunIntentAnswer) => void = () => {}): Promise<void> {
    const started = Date.now()
    const refuse = (reason: string): void => { answer({ ok: false, reason }) }
    const pending = this._pending
    if (!pending || pending.token !== token) { refuse('no write is waiting for that confirmation'); return }
    this._pending = undefined
    if (this._now() > pending.expiresAt) { refuse('the confirmation expired; ask again'); return }
    const sub = this._feeds.get(pending.request.feed)
    if (!sub || !sub.isOpen) { refuse('that feed is no longer open'); return }
    if (this._writesInFlight >= ACTION_LIMITS.writesInFlight) { refuse('another write is still running'); return }
    const spent = pending.by === 'assistant' ? this._budgets.assistant : this._budgets.shared
    await this._execute(sub, pending.prepared, pending.request, answer, spent, started, pending.idempotencyKey)
  }

  cancelIntent(token: string): boolean {
    if (this._pending?.token !== token) { return false }
    this._pending = undefined
    return true
  }

  private _token(): string { return (this._options.token ?? randomUUID)() }

  private _now(): number { return (this._options.now ?? Date.now)() }

  private async _execute(sub: FeedSubscription, prepared: PreparedRun, request: RunIntentRequest, answer: (result: RunIntentAnswer) => void, spent: ActionBudget, started: number, idempotencyKey?: string): Promise<void> {
    const refuse = (reason: string): void => { answer({ ok: false, reason }) }
    spent.inFlight++
    const controller = new AbortController()
    const running = prepared.run(controller.signal, idempotencyKey ? { idempotencyKey } : {})
    // A write's slot is held until the source has really finished, even after the deadline has answered the page.
    if (prepared.effect === 'write') {
      this._writesInFlight++
      void running.catch(() => {}).finally(() => { this._writesInFlight-- })
    }
    const ms = this._options.actionDeadlineMs ?? ACTION_DEADLINE_MS
    let timer: ReturnType<typeof setTimeout> | undefined
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => { controller.abort(); reject(new Error(`the source did not answer within ${Math.ceil(ms / 1000)} s`)) }, ms)
    })
    let outcome: 'ok' | 'failed' = 'failed'
    try {
      const result = await Promise.race([running, deadline])
      if (result.type === 'delta') {
        const applied = this._deliver(sub, { type: 'delta', delta: result.delta, ...(result.at ? { at: result.at } : {}) })
        if (!applied.ok) { refuse(`the source's answer broke the graph rules: ${applied.reason}`); return }
        const d = result.delta
        const changed = (d.upsertNodes?.length ?? 0) + (d.removeNodes?.length ?? 0) + (d.upsertLinks?.length ?? 0) + (d.removeLinks?.length ?? 0)
        answer({ ok: true, result: { type: 'delta', changed } })
      } else {
        answer({ ok: true, result })
      }
      outcome = 'ok'
    } catch (err) {
      refuse((err as Error).message)
    } finally {
      clearTimeout(timer)
      spent.inFlight--
      this._emit({ type: 'IntentRun', feed: sub.feed, intent: request.intent, effect: prepared.effect, outcome, ms: Date.now() - started })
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

    if (!take(this._opens, FEED_OPEN_LIMITS.burst, FEED_OPEN_LIMITS.perSecond)) {
      answer({ ok: false, reason: `Too many feeds opened: at most ${FEED_OPEN_LIMITS.burst} at once, then ${FEED_OPEN_LIMITS.perSecond} a second` })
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

    const sink = (payload: Payload): void => { this._deliver(sub, payload) }

    try {
      const report = (event: BoundaryEvent): void => {
        if (!sub.isOpen) { return }
        sub.health.boundary(event)
        this._healthChanged(sub)
      }
      sub.attachClose(await prepared.start(sink, report, { session: this.id, feed: sub.feed }))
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
