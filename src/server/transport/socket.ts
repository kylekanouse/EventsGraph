import { Server, Socket } from 'socket.io'
import { CancelIntentRequestSchema, ConfirmIntentRequestSchema, FeedEnded, FeedRejected, OpenFeedAnswer, OpenFeedRequestSchema, RunIntentAnswer, RunIntentRequestSchema } from '../../contract'
import { logger } from '../platform/logger'
import SessionRegistry from '../session/SessionRegistry'
import Session, { ActionRunner, FeedOpener, SessionEvent } from '../session/Session'
import RoomRegistry from '../room/RoomRegistry'
import { registerRoomHandlers } from '../room/roomHandlers'
import ModelProxy from '../assistant/ModelProxy'
import { registerAssistantHandlers } from '../assistant/assistantHandlers'
import { feedAudit } from './feedAudit'

type Ack<T> = (answer: T) => void

const acknowledge = <T>(ack: unknown, answer: T): void => { if (typeof ack === 'function') { (ack as Ack<T>)(answer) } }

// Domain events become wire events; FeedOpened has none, since the open's own answer names the feed.
const forward = (socket: Socket) => (event: SessionEvent): void => {
  switch (event.type) {
    case 'PayloadApplied': socket.emit('feedMessage', event.message); break
    case 'PayloadRejected': socket.emit('feedRejected', { feed: event.feed, type: event.messageType, reason: event.reason } satisfies FeedRejected); break
    case 'FeedHealthChanged': socket.emit('feedHealth', event.health); break
    case 'FeedEnded': socket.emit('feedEnded', { feed: event.feed, status: event.status, ...(event.reason !== undefined ? { reason: event.reason } : {}) } satisfies FeedEnded); break
  }
}

/**
 * socket transport
 *
 * @description The viewer protocol over Socket.IO. Each connection is its own session: its requests, feeds and
 *              messages never reach another viewer.
 */

export default (io: Server, opener: FeedOpener & ActionRunner, sessions: SessionRegistry = new SessionRegistry(), rooms: RoomRegistry = new RoomRegistry(), assistant?: ModelProxy): SessionRegistry => {

  io.on('connection', (socket: Socket) => {

    const session: Session = sessions.open(socket.id, (event, payload, timeoutMs) => socket.timeout(timeoutMs).emitWithAck(event, payload))
    session.on(forward(socket))
    const audit = feedAudit(session.id)
    session.on(audit.listen)

    socket.on('openFeed', (raw: unknown, ack?: unknown): void => {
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

    socket.on('runIntent', (raw: unknown, ack?: unknown): void => {
      const parsed = RunIntentRequestSchema.safeParse(raw)
      if (!parsed.success) {
        acknowledge<RunIntentAnswer>(ack, { ok: false, reason: 'Invalid request: ' + parsed.error.issues.map((issue) => `${issue.path.join('.') || 'request'} ${issue.message}`).join('; ') })
        return
      }
      void session.runIntent(parsed.data, opener, (answer) => acknowledge(ack, answer), parsed.data.by ?? 'viewer')
    })

    socket.on('confirmIntent', (raw: unknown, ack?: unknown): void => {
      const parsed = ConfirmIntentRequestSchema.safeParse(raw)
      if (!parsed.success) { acknowledge<RunIntentAnswer>(ack, { ok: false, reason: 'Invalid request: a confirmation is its token alone' }); return }
      void session.confirmIntent(parsed.data.token, (answer) => acknowledge(ack, answer))
    })

    socket.on('cancelIntent', (raw: unknown, ack?: unknown): void => {
      const parsed = CancelIntentRequestSchema.safeParse(raw)
      acknowledge(ack, { ok: parsed.success && session.cancelIntent(parsed.data.token) })
    })

    socket.on('closeFeed', (payload: { feed?: unknown } | undefined, ack?: unknown): void => {
      if (typeof payload?.feed === 'string') { session.closeFeed(payload.feed) }
      acknowledge(ack, { ok: true })
    })

    socket.on('closeFeeds', (_payload: unknown, ack?: unknown): void => {
      acknowledge(ack, { ok: true, closed: session.closeAll() })
    })

    socket.on('agentControl', (payload: { allow?: unknown } | undefined, ack?: unknown): void => {
      session.allowAgentControl(payload?.allow === true)
      logger.info({ session: session.id, allow: session.agentControl }, 'SOCKET: agent control')
      acknowledge(ack, { allow: session.agentControl, session: session.id })
    })

    // Rooms carry presence only and never touch the session's feeds.
    registerRoomHandlers(socket, rooms)

    // The model proxy carries model calls only; it never touches the session either.
    registerAssistantHandlers(socket, assistant)

    socket.on('disconnect', (reason: string) => {
      logger.info({ reason, session: session.id }, 'SOCKET: disconnect')
      sessions.close(session.id)
    })
  })

  return sessions
}
