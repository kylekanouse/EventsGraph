import { Server, Socket } from "socket.io"
import EventsGraphService from './lib/EventsGraphService'
import IEventsGraphCollectionContextRequest from "./domain/IEventsGraphCollectionContextRequest"
import IEventsGraphCollectionContextResponse from "./domain/IEventsGraphCollectionContextResponse"
import { GraphDataRequestSchema } from './domain/schemas'
import { logger } from './lib/logger'
import EventsGraphDataRepo from './lib/repos/EventsGraphDataRepo'
import SessionRegistry from './session/SessionRegistry'
import Session, { FeedSources } from './session/Session'
import RoomRegistry from './room/RoomRegistry'
import { registerRoomHandlers } from './room/roomHandlers'

const parseRequest = (socket: Socket, raw: unknown): IEventsGraphCollectionContextRequest | undefined => {

  let parsed: unknown
  try {
    parsed = (typeof raw === 'string') ? JSON.parse(raw) : raw
  } catch {
    socket.emit('error', { message: 'Invalid JSON' })
    return undefined
  }

  const result = GraphDataRequestSchema.safeParse(parsed)
  if (!result.success) {
    socket.emit('error', { message: 'Invalid request', errors: result.error.issues })
    return undefined
  }

  return result.data as IEventsGraphCollectionContextRequest
}

const defaultSources: FeedSources = {
  getDataStream: (request, cb) => EventsGraphService.getDataStream(request, cb),
  openFeed: (request, send) => EventsGraphDataRepo.openFeed(request, send),
}

// Each connection is its own session: its requests, feeds and messages never reach another viewer.
export default (io: Server, sources: FeedSources = defaultSources, sessions: SessionRegistry = new SessionRegistry(), rooms: RoomRegistry = new RoomRegistry()): SessionRegistry => {

  io.on("connection", (socket: Socket) => {

    const session: Session = sessions.open(socket.id, {
      emit: (event, payload) => socket.emit(event, payload),
      request: (event, payload, timeoutMs) => socket.timeout(timeoutMs).emitWithAck(event, payload),
    })

    socket.on("getGraphData", (raw: unknown): void => {
      const request = parseRequest(socket, raw)
      if (!request) { return }

      EventsGraphService.getData(request).then((res: IEventsGraphCollectionContextResponse) => {
        session.send("graphData", res)
      }).catch((err) => {
        logger.error({ err }, 'EventsGraphService error')
      })
    })

    socket.on("getGraphDataStream", (raw: unknown): void => {
      const request = parseRequest(socket, raw)
      if (request) { session.openV1Stream(request, sources) }
    })

    socket.on("getGraphFeed", (raw: unknown): void => {
      const request = parseRequest(socket, raw)
      if (request) { void session.openV2Feed(request, sources) }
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
