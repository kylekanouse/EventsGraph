import { CancelIntentRequestSchema, ConfirmIntentRequestSchema, FeedEnded, FeedRejected, OpenFeedAnswer, OpenFeedRequestSchema, RunIntentAnswer, RunIntentRequestSchema } from '../../contract'
import { logger } from '../platform/logger'
import SessionRegistry from '../session/SessionRegistry'
import Session, { ActionRunner, AskPage, FeedOpener, SessionEvent } from '../session/Session'
import { feedAudit } from './feedAudit'

type Ack<T> = (answer: T) => void

const acknowledge = <T>(ack: unknown, answer: T): void => { if (typeof ack === 'function') { (ack as Ack<T>)(answer) } }

// One viewer's connection, whatever carries it. An ack is the last argument of an event whose sender wants an answer.
export interface ViewerConnection {
  id: string
  on(event: string, handler: (payload: any, ack?: unknown) => void): void
  emit(event: string, payload: unknown): void
  ask: AskPage
}

// Domain events become wire events; FeedOpened has none, since the open's own answer names the feed.
const forward = (connection: ViewerConnection) => (event: SessionEvent): void => {
  switch (event.type) {
    case 'PayloadApplied': connection.emit('feedMessage', event.message); break
    case 'PayloadRejected': connection.emit('feedRejected', { feed: event.feed, type: event.messageType, reason: event.reason } satisfies FeedRejected); break
    case 'FeedHealthChanged': connection.emit('feedHealth', event.health); break
    case 'FeedEnded': connection.emit('feedEnded', { feed: event.feed, status: event.status, ...(event.reason !== undefined ? { reason: event.reason } : {}) } satisfies FeedEnded); break
  }
}

/**
 * serveViewer
 *
 * @description The viewer protocol for one connection, which is its own session: its requests, feeds and messages
 *              never reach another viewer.
 */

export const serveViewer = (connection: ViewerConnection, opener: FeedOpener & ActionRunner, sessions: SessionRegistry): Session => {

  const session: Session = sessions.open(connection.id, connection.ask)
  session.on(forward(connection))
  const audit = feedAudit(session.id)
  session.on(audit.listen)

  connection.on('openFeed', (raw: unknown, ack?: unknown): void => {
    const parsed = OpenFeedRequestSchema.safeParse(raw)
    if (!parsed.success) {
      acknowledge<OpenFeedAnswer>(ack, { ok: false, reason: 'Invalid request: ' + parsed.error.issues.map((issue) => `${issue.path.join('.') || 'request'} ${issue.message}`).join('; ') })
      return
    }
    void session.open(parsed.data, opener, (answer) => {
      if (!answer.ok) { audit.refused(parsed.data, answer.reason) }
      acknowledge(ack, answer)
    })
  })

  connection.on('runIntent', (raw: unknown, ack?: unknown): void => {
    const parsed = RunIntentRequestSchema.safeParse(raw)
    if (!parsed.success) {
      acknowledge<RunIntentAnswer>(ack, { ok: false, reason: 'Invalid request: ' + parsed.error.issues.map((issue) => `${issue.path.join('.') || 'request'} ${issue.message}`).join('; ') })
      return
    }
    void session.runIntent(parsed.data, opener, (answer) => acknowledge(ack, answer), parsed.data.by ?? 'viewer')
  })

  connection.on('confirmIntent', (raw: unknown, ack?: unknown): void => {
    const parsed = ConfirmIntentRequestSchema.safeParse(raw)
    if (!parsed.success) { acknowledge<RunIntentAnswer>(ack, { ok: false, reason: 'Invalid request: a confirmation is its token alone' }); return }
    void session.confirmIntent(parsed.data.token, (answer) => acknowledge(ack, answer))
  })

  connection.on('cancelIntent', (raw: unknown, ack?: unknown): void => {
    const parsed = CancelIntentRequestSchema.safeParse(raw)
    acknowledge(ack, { ok: parsed.success && session.cancelIntent(parsed.data.token) })
  })

  connection.on('closeFeed', (payload: { feed?: unknown } | undefined, ack?: unknown): void => {
    if (typeof payload?.feed === 'string') { session.closeFeed(payload.feed) }
    acknowledge(ack, { ok: true })
  })

  connection.on('closeFeeds', (_payload: unknown, ack?: unknown): void => {
    acknowledge(ack, { ok: true, closed: session.closeAll() })
  })

  connection.on('agentControl', (payload: { allow?: unknown } | undefined, ack?: unknown): void => {
    session.allowAgentControl(payload?.allow === true)
    logger.info({ session: session.id, allow: session.agentControl }, 'SOCKET: agent control')
    acknowledge(ack, { allow: session.agentControl, session: session.id })
  })

  return session
}
