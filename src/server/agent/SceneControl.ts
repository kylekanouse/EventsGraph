import { v4 as uuidv4 } from 'uuid'
import { Manifest } from '../../contract'
import Session from '../session/Session'
import SessionRegistry from '../session/SessionRegistry'

export const AGENT_COMMAND_EVENT: string = 'agentCommand'

export interface SceneControlDeps {
  sessions: SessionRegistry
  manifests(): Promise<Manifest[]>
  timeoutMs?: number
}

export type FeedStatus = 'receiving' | 'completed' | 'failed' | 'waiting'

export interface OpenFeedResult {
  session: string
  collection: string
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

  constructor(deps: SceneControlDeps) {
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

  listSessions(): Array<{ session: string, feeds: Array<{ feed: string, collection: string, context: string, status: string }> }> {
    return this._sessions.list().filter((session) => session.agentControl).map((session) => ({
      session: session.id,
      feeds: session.openFeeds.map((sub) => ({ feed: sub.feed, collection: sub.context.oracleId, context: sub.context.contextId, status: sub.status })),
    }))
  }

  async listOracles(): Promise<Array<{ id: string, label: string, contexts: Array<Record<string, unknown>> }>> {
    return (await this._manifests()).map((manifest) => ({
      id: manifest.oracle.id,
      label: manifest.oracle.label,
      contexts: manifest.contexts.map((context) => ({
        id: context.id, label: context.label, streamable: context.streamable, params: context.params,
      })),
    }))
  }

  async openFeed(input: { session?: string, collection: string, context: string, params?: Record<string, unknown> }): Promise<OpenFeedResult> {

    const session = this._resolve(input.session)
    const manifest = (await this._manifests()).find((m) => m.oracle.id === input.collection)
    const context = manifest?.contexts.find((c) => c.id === input.context)
    if (!context) { throw new Error(`No context ${input.context} in ${input.collection}. Use list_oracles.`) }

    const requestId = uuidv4()
    const request = {
      collection: input.collection, context: input.context, params: input.params || {},
      isStream: context.streamable, contractVersion: context.contractVersion, requestId,
    }
    const base = { session: session.id, collection: input.collection, context: input.context }
    const oneShotV1 = context.contractVersion === '1' && !context.streamable

    let stopObserving = (): void => {}
    const outcome = new Promise<OpenFeedResult>((resolve) => {
      let feed: string | undefined
      const timer = setTimeout(() => resolve({ ...base, feed, status: 'waiting' }), this._timeoutMs)
      const done = (result: OpenFeedResult): void => { clearTimeout(timer); resolve(result) }
      stopObserving = session.observe((event, payload) => {
        if (oneShotV1) {
          if (event === 'graphData') { done({ ...base, status: 'completed' }) }
          return
        }
        if (event === 'feedOpened' && payload?.requestId === requestId) { feed = payload.feed; return }
        if (event === 'error' && feed === undefined) { done({ ...base, status: 'failed', reason: payload?.message }); return }
        if (feed === undefined || payload?.feed !== feed) { return }
        if (event === 'feedFailed') { done({ ...base, feed, status: 'failed', reason: payload.reason }) }
        if (event === 'graphStream' || event === 'graphMessage') {
          done({ ...base, feed, status: payload?.type === 'complete' ? 'completed' : 'receiving' })
        }
      })
    })

    try {
      await this._ask(session, { command: 'openFeed', request })
      return await outcome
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

  async describeScene(input: { session?: string, kind?: string, limit?: number }): Promise<Record<string, unknown>> {
    const session = this._resolve(input.session)
    const scene = await this._ask(session, { command: 'describeScene', kind: input.kind, limit: input.limit ?? 50 })
    return { session: session.id, feeds: this.listSessions().find((s) => s.session === session.id)?.feeds ?? [], ...scene }
  }
}
