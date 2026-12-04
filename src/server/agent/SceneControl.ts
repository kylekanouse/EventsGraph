import { Manifest, RunIntentAnswer, RunIntentRequestSchema } from '../../contract'
import Session, { ActionRunner, SessionEvent } from '../session/Session'
import SessionRegistry from '../session/SessionRegistry'

export const AGENT_COMMAND_EVENT: string = 'agentCommand'

export interface SceneControlDeps {
  sessions: SessionRegistry
  manifests(): Promise<Manifest[]>
  // Without one, agents cannot run intents.
  actions?: ActionRunner
  timeoutMs?: number
}

export type FeedStatus = 'receiving' | 'completed' | 'failed' | 'waiting'

export interface OpenFeedResult {
  session: string
  oracle: string
  context: string
  feed?: string
  status: FeedStatus
  reason?: string
}

type Answer = { ok: true, [key: string]: unknown } | { ok: false, reason: string }

/**
 * SceneControl
 *
 * @description What an agent can do to a viewer's scene. Feeds are opened by the viewer's own page, through the same
 *              path as the HUD, so the page applies the context's encoding and tracks the feed as if the viewer had
 *              asked; focus, filter and description are answered by the page, which holds the scene.
 */

export default class SceneControl {

  private _sessions       : SessionRegistry

  private _manifests      : () => Promise<Manifest[]>

  private _timeoutMs      : number

  private _actions        : ActionRunner | undefined

  constructor(deps: SceneControlDeps) {
    this._actions   = deps.actions
    this._sessions  = deps.sessions
    this._manifests = deps.manifests
    this._timeoutMs = deps.timeoutMs ?? 10000
  }

  private _resolve(id?: string): Session {

    if (id !== undefined) {
      const session = this._sessions.get(id)
      if (!session?.agentControl) { throw new Error(`No session ${id} that allows agent control. Use list_sessions.`) }
      return session
    }

    const allowed = this._sessions.list().filter((session) => session.agentControl)
    if (allowed.length === 1) { return allowed[0] }
    if (allowed.length === 0) { throw new Error('No viewer has allowed agent control. Open Events Graph with ?agent in the URL.') }
    throw new Error(`Several sessions allow agent control; name one: ${allowed.map((session) => session.id).join(', ')}`)
  }

  private async _ask(session: Session, command: Record<string, unknown>): Promise<Record<string, unknown>> {
    let answer: Answer
    try {
      answer = await session.ask(AGENT_COMMAND_EVENT, command, this._timeoutMs) as Answer
    } catch {
      throw new Error(`The viewer's page did not answer within ${this._timeoutMs} ms`)
    }
    if (!answer || typeof answer !== 'object') { throw new Error('The viewer\'s page gave no answer') }
    if (answer.ok !== true) { throw new Error(answer.reason || 'The viewer\'s page refused the command') }
    const rest: Record<string, unknown> = { ...answer }
    delete rest.ok
    return rest
  }

  listSessions(): Array<{ session: string, feeds: Array<{ feed: string, oracle: string, context: string, status: string }> }> {
    return this._sessions.list().filter((session) => session.agentControl).map((session) => ({
      session: session.id,
      feeds: session.openFeeds.map((sub) => ({ feed: sub.feed, oracle: sub.context.oracleId, context: sub.context.contextId, status: sub.status })),
    }))
  }

  async listOracles(): Promise<Array<{ id: string, label: string, contexts: Array<Record<string, unknown>> }>> {
    return (await this._manifests()).map((manifest) => ({
      id: manifest.oracle.id,
      label: manifest.oracle.label,
      contexts: manifest.contexts.map((context) => ({
        id: context.id, label: context.label, streamable: context.streamable, params: context.params,
        ...(context.intents?.some((intent) => intent.effect === 'read') ? { intents: context.intents.filter((intent) => intent.effect === 'read').map(({ intent, label, target, on, params, result }) => ({ intent, label, target: target ?? 'node', ...(on ? { on } : {}), ...(params ? { params } : {}), ...(result ? { result } : {}) })) } : {}),
      })),
    }))
  }

  // The page opens the feed through the same path as the HUD and answers with its id. Events are recorded from before
  // the request, since the feed's first message can arrive before the page's answer.
  async openFeed(input: { session?: string, oracle: string, context: string, params?: Record<string, unknown> }): Promise<OpenFeedResult> {

    const session = this._resolve(input.session)
    const manifest = (await this._manifests()).find((m) => m.oracle.id === input.oracle)
    const context = manifest?.contexts.find((c) => c.id === input.context)
    if (!context) { throw new Error(`No context ${input.context} in ${input.oracle}. Use list_oracles.`) }

    const request = { oracle: input.oracle, context: input.context, params: input.params || {} }
    const base = { session: session.id, oracle: input.oracle, context: input.context }

    const seen: SessionEvent[] = []
    let waiting: ((event: SessionEvent) => void) | undefined
    const stopObserving = session.on((event) => { seen.push(event); waiting?.(event) })

    const outcomeOf = (event: SessionEvent, feed: string): OpenFeedResult | undefined => {
      if (event.feed !== feed) { return undefined }
      if (event.type === 'FeedEnded') { return { ...base, feed, status: event.status === 'completed' ? 'completed' : 'failed', ...(event.reason ? { reason: event.reason } : {}) } }
      if (event.type === 'PayloadApplied') { return { ...base, feed, status: event.message.type === 'complete' ? 'completed' : 'receiving' } }
      return undefined
    }

    try {
      const answer = await this._ask(session, { command: 'openFeed', request })
      if (typeof answer.feed !== 'string') { return { ...base, status: 'failed', reason: String(answer.reason || 'the page did not open a feed') } }
      const feed = answer.feed

      for (const event of seen) {
        const outcome = outcomeOf(event, feed)
        if (outcome) { return outcome }
      }

      return await new Promise<OpenFeedResult>((resolve) => {
        const timer = setTimeout(() => resolve({ ...base, feed, status: 'waiting' }), this._timeoutMs)
        waiting = (event): void => {
          const outcome = outcomeOf(event, feed)
          if (outcome) { clearTimeout(timer); resolve(outcome) }
        }
      })
    } finally {
      stopObserving()
    }
  }

  closeFeeds(input: { session?: string }): { session: string, closed: string[] } {
    const session = this._resolve(input.session)
    const closed = session.openFeeds.map((sub) => sub.feed)
    session.closeAll()
    return { session: session.id, closed }
  }

  async focusNode(input: { session?: string, node: string }): Promise<Record<string, unknown>> {
    const session = this._resolve(input.session)
    return { session: session.id, ...await this._ask(session, { command: 'focusNode', node: input.node }) }
  }

  async filterKinds(input: { session?: string, kinds?: string[] }): Promise<Record<string, unknown>> {
    const session = this._resolve(input.session)
    return { session: session.id, ...await this._ask(session, { command: 'filterKinds', kinds: input.kinds ?? null }) }
  }

  async describeEntity(input: { session?: string, node?: string, link?: { source: string, target: string } }): Promise<Record<string, unknown>> {
    const session = this._resolve(input.session)
    if ((input.node === undefined) === (input.link === undefined)) { throw new Error('Name a node or a link, not both.') }
    return { session: session.id, ...await this._ask(session, { command: 'describeEntity', ...(input.node !== undefined ? { node: input.node } : { link: input.link }) }) }
  }

  async find(input: { session?: string, query: string, limit?: number }): Promise<Record<string, unknown>> {
    const session = this._resolve(input.session)
    return { session: session.id, ...await this._ask(session, { command: 'find', query: input.query, limit: input.limit ?? 8 }) }
  }

  async recentEvents(input: { session?: string, node?: string, link?: { source: string, target: string }, kind?: string, entry?: string, errors?: boolean, seconds?: number, limit?: number }): Promise<Record<string, unknown>> {
    const session = this._resolve(input.session)
    if (input.node !== undefined && input.link !== undefined) { throw new Error('Name a node or a link, not both.') }
    const { node, link, kind, entry, errors, seconds } = input
    return { session: session.id, ...await this._ask(session, { command: 'recentEvents', node, link, kind, entry, errors, seconds, limit: input.limit ?? 20 }) }
  }

  async chooseView(input: { session?: string, view: string }): Promise<Record<string, unknown>> {
    const session = this._resolve(input.session)
    return { session: session.id, ...await this._ask(session, { command: 'chooseView', view: input.view }) }
  }

  async setLayers(input: { session?: string, show?: string[], hide?: string[], solo?: string }): Promise<Record<string, unknown>> {
    const session = this._resolve(input.session)
    return { session: session.id, ...await this._ask(session, { command: 'setLayers', show: input.show ?? [], hide: input.hide ?? [], ...(input.solo !== undefined ? { solo: input.solo } : {}) }) }
  }

  async home(input: { session?: string }): Promise<Record<string, unknown>> {
    const session = this._resolve(input.session)
    return { session: session.id, ...await this._ask(session, { command: 'home' }) }
  }

  async setCamera(input: { session?: string, position: [number, number, number], target: [number, number, number] }): Promise<Record<string, unknown>> {
    const session = this._resolve(input.session)
    return { session: session.id, ...await this._ask(session, { command: 'setCamera', position: input.position, target: input.target }) }
  }

  // Read intents only: the broker refuses writes, and refuses reads the operator has not allowed for the source.
  async runIntent(input: { session?: string, feed?: string, intent: string, node?: string, link?: { source: string, target: string }, params?: Record<string, unknown> }): Promise<Record<string, unknown>> {
    const session = this._resolve(input.session)
    const sub = this._feedOf(session, input.feed)
    if (!sub) { return { session: session.id, ok: false, reason: 'name the feed: the session has none or several open' } }
    const declared = (await this._manifests()).find((m) => m.oracle.id === sub.context.oracleId.toLowerCase())?.contexts.find((c) => c.id === sub.context.contextId)?.intents?.find((i) => i.intent === input.intent)
    if (!declared || declared.effect !== 'read') { return { session: session.id, ok: false, reason: `${input.intent} is not a read intent of this context` } }
    if (!this._actions) { return { session: session.id, ok: false, reason: 'this server does not run intents' } }
    const parsed = RunIntentRequestSchema.safeParse({
      feed: sub.feed, intent: input.intent, params: input.params ?? {},
      target: input.node !== undefined ? { node: input.node } : input.link ? { link: input.link } : { scene: true },
    })
    if (!parsed.success) { return { session: session.id, ok: false, reason: parsed.error.issues.map((issue) => issue.message).join('; ') } }
    const answer = await new Promise<RunIntentAnswer>((resolve) => { void session.runIntent(parsed.data, this._actions as ActionRunner, resolve, 'agent') })
    return { session: session.id, ...answer }
  }

  private _feedOf(session: Session, feed?: string) {
    return feed ? session.openFeeds.find((sub) => sub.feed === feed) : session.openFeeds.length === 1 ? session.openFeeds[0] : undefined
  }

  // What the viewer's feed holds, the shared world and their own overlay, as the server sent it: by type and property.
  queryWorld(input: { session?: string, feed?: string, type?: string, where?: Record<string, string | number | boolean>, limit?: number }): Record<string, unknown> {
    const session = this._resolve(input.session)
    const sub = this._feedOf(session, input.feed)
    if (!sub) { return { session: session.id, ok: false, reason: 'name the feed: the session has none or several open' } }
    const matching = sub.graph.toGraph().nodes.filter((node) => (input.type === undefined || node.kind === input.type)
      && Object.entries(input.where ?? {}).every(([key, value]) => node.attrs?.[key] === value))
    const limit = Math.max(0, Math.min(input.limit ?? 50, 500))
    return {
      session: session.id, feed: sub.feed, ok: true, total: matching.length,
      entities: matching.slice(0, limit).map((node) => ({ id: node.id, type: node.kind, label: node.label, properties: node.attrs ?? {} })),
    }
  }

  async describeScene(input: { session?: string, kind?: string, limit?: number }): Promise<Record<string, unknown>> {
    const session = this._resolve(input.session)
    const scene = await this._ask(session, { command: 'describeScene', kind: input.kind, limit: input.limit ?? 50 })
    return { session: session.id, feeds: this.listSessions().find((s) => s.session === session.id)?.feeds ?? [], ...scene }
  }
}
