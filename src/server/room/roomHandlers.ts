import { Socket } from 'socket.io'
import { logger } from '../platform/logger'
import { JoinRoomSchema, PoseSchema, cleanName } from './presence'
import RoomRegistry from './RoomRegistry'

const channel = (roomId: string): string => `room:${roomId}`

type Ack = (answer: Record<string, unknown>) => void

const acknowledge = (ack: unknown, answer: Record<string, unknown>): void => { if (typeof ack === 'function') { (ack as Ack)(answer) } }

/**
 * registerRoomHandlers
 *
 * @description Room join and leave, and the presence relay, for one connection. Poses go to the others in the room
 *              only, as volatile messages: a late pose is worth less than the next one.
 */

export const registerRoomHandlers = (socket: Socket, rooms: RoomRegistry): void => {

  const leave = (): void => {
    const room = rooms.roomOf(socket.id)
    if (!room) { return }
    const participant = room.leave(socket.id)
    rooms.left(socket.id)
    void socket.leave(channel(room.id))
    if (participant) { socket.to(channel(room.id)).emit('participantLeft', { id: participant.id }) }
  }

  socket.on('joinRoom', (payload: unknown, ack?: unknown): void => {

    const parsed = JoinRoomSchema.safeParse(payload)
    if (!parsed.success) { acknowledge(ack, { ok: false, reason: parsed.error.issues[0]?.message || 'invalid request' }); return }

    if (rooms.roomOf(socket.id)?.id !== parsed.data.room) { leave() }

    const room = rooms.open(parsed.data.room)
    const joined = room.join(socket.id, cleanName(parsed.data.name, `Guest ${room.size + 1}`))
    if (!joined.ok) {
      if (room.size === 0) { rooms.left(socket.id) }
      acknowledge(ack, { ok: false, reason: joined.reason })
      return
    }

    rooms.entered(socket.id, room)
    void socket.join(channel(room.id))
    const { id, name, color } = joined.participant
    socket.to(channel(room.id)).emit('participantJoined', { id, name, color })
    logger.info({ session: socket.id, room: room.id, participants: room.size }, 'ROOM: joined')
    acknowledge(ack, { ok: true, room: room.id, you: { id, name, color }, participants: room.participants().filter((p) => p.id !== id) })
  })

  socket.on('leaveRoom', (_payload: unknown, ack?: unknown): void => {
    leave()
    acknowledge(ack, { ok: true })
  })

  socket.on('pose', (payload: unknown): void => {
    const room = rooms.roomOf(socket.id)
    if (!room) { return }
    const parsed = PoseSchema.safeParse(payload)
    if (!parsed.success) { return }
    const participant = room.move(socket.id, parsed.data, Date.now(), rooms.options.minPoseIntervalMs)
    if (participant) { socket.to(channel(room.id)).volatile.emit('participantMoved', { id: participant.id, pose: parsed.data }) }
  })

  socket.on('disconnect', leave)
}
