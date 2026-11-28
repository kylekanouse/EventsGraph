import Room from './Room'

export interface RoomOptions {
  capacity: number
  minPoseIntervalMs: number
}

export const DEFAULT_ROOM_OPTIONS: RoomOptions = { capacity: 8, minPoseIntervalMs: 45 }

/**
 * RoomRegistry
 *
 * @description Rooms by id. A room exists while someone is in it; a viewer is in at most one room.
 */

export default class RoomRegistry {

  readonly options        : RoomOptions

  private _rooms          : Map<string, Room>       = new Map()

  private _roomOf         : Map<string, string>     = new Map()

  constructor(options: Partial<RoomOptions> = {}) {
    this.options = { ...DEFAULT_ROOM_OPTIONS, ...options }
  }

  get(id: string): Room | undefined { return this._rooms.get(id) }

  roomOf(sessionId: string): Room | undefined {
    const id = this._roomOf.get(sessionId)
    return id === undefined ? undefined : this._rooms.get(id)
  }

  open(id: string): Room {
    let room = this._rooms.get(id)
    if (!room) { room = new Room(id, this.options.capacity); this._rooms.set(id, room) }
    return room
  }

  entered(sessionId: string, room: Room): void { this._roomOf.set(sessionId, room.id) }

  left(sessionId: string): void {
    const room = this.roomOf(sessionId)
    this._roomOf.delete(sessionId)
    if (room && room.size === 0) { this._rooms.delete(room.id) }
  }
}
