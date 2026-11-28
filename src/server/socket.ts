import { Server, Socket } from "socket.io"
import { ContextRequest, ContextRequestSchema } from '../contract'
import { logger } from './platform/logger'
import SessionRegistry from './session/SessionRegistry'
import Session, { FeedOpener } from './session/Session'
import RoomRegistry from './room/RoomRegistry'
import { registerRoomHandlers } from './room/roomHandlers'

const parseRequest = (socket: Socket, raw: unknown): ContextRequest | undefined => {

  let parsed: unknown
  try {
    parsed = (typeof raw === 'string') ? JSON.parse(raw) : raw
  } catch {
    socket.emit('error', { message: 'Invalid JSON' })
    return undefined
  }

  const result = ContextRequestSchema.safeParse(parsed)
  if (!result.success) {
    socket.emit('error', { message: 'Invalid request', errors: result.error.issues })
    return undefined
  }

  return result.data as ContextRequest
}

// Each connection is its own session: its requests, feeds and messages never reach another viewer.
export default (io: Server, opener: FeedOpener, sessions: SessionRegistry = new SessionRegistry(), rooms: RoomRegistry = new RoomRegistry()): SessionRegistry => {

  io.on("connection", (socket: Socket) => {

    const session: Session = sessions.open(socket.id, {
      emit: (event, payload) => socket.emit(event, payload),
      request: (event, payload, timeoutMs) => socket.timeout(timeoutMs).emitWithAck(event, payload),
    })

    socket.on("getGraphFeed", (raw: unknown): void => {
      const request = parseRequest(socket, raw)
      if (request) { void session.openFeed(request, opener) }
    })

    socket.on("closeFeed", (payload: { feed?: unknown } | undefined): void => {
      if (typeof payload?.feed === 'string') { session.closeFeed(payload.feed) }
    })

    socket.on("closeStream", (): void => {
      session.closeAll()
      socket.emit("streamsClosed", {})
    })

    socket.on("agentControl", (payload: { allow?: unknown } | undefined, ack?: unknown): void => {
      session.allowAgentControl(payload?.allow === true)
      logger.info({ session: session.id, allow: session.agentControl }, 'SOCKET: agent control')
      if (typeof ack === 'function') { ack({ allow: session.agentControl, session: session.id }) }
    })

    // Rooms carry presence only and never touch the session's feeds.
    registerRoomHandlers(socket, rooms)

    socket.on("disconnect", (reason: string) => {
      logger.info({ reason, session: session.id }, 'SOCKET: disconnect')
      sessions.close(session.id)
    })
  })

  return sessions
}
