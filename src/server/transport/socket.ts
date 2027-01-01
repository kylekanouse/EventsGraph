import { Server, Socket } from 'socket.io'
import { logger } from '../platform/logger'
import SessionRegistry from '../session/SessionRegistry'
import { ActionRunner, FeedOpener } from '../session/Session'
import RoomRegistry from '../room/RoomRegistry'
import { registerRoomHandlers } from '../room/roomHandlers'
import ModelProxy from '../assistant/ModelProxy'
import { registerAssistantHandlers } from '../assistant/assistantHandlers'
import { serveViewer } from './viewer'

/**
 * socket transport
 *
 * @description The viewer protocol over Socket.IO. Each connection is its own session: its requests, feeds and
 *              messages never reach another viewer.
 */

export default (io: Server, opener: FeedOpener & ActionRunner, sessions: SessionRegistry = new SessionRegistry(), rooms: RoomRegistry = new RoomRegistry(), assistant?: ModelProxy): SessionRegistry => {

  io.on('connection', (socket: Socket) => {

    const session = serveViewer({
      id: socket.id,
      on: (event, handler) => { socket.on(event, handler) },
      emit: (event, payload) => { socket.emit(event, payload) },
      ask: (event, payload, timeoutMs) => socket.timeout(timeoutMs).emitWithAck(event, payload),
    }, opener, sessions)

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
