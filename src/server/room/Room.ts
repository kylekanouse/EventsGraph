import { v4 as uuidv4 } from 'uuid'
import { PARTICIPANT_COLORS, Pose } from './presence'

export interface ParticipantView {
  id: string
  name: string
  color: string
  pose?: Pose
}

export interface Participant extends ParticipantView {
  readonly sessionId: string
  lastPoseAt: number
}

export type JoinResult = { ok: true, participant: Participant } | { ok: false, reason: string }

/**
 * Room
 *
 * @description A shared space: who is in it and where they are. It holds presence only, never graph data, so each
 *              participant keeps seeing the graph their own session was given.
 */

export default class Room {

  readonly id             : string

  readonly capacity       : number

  private _participants   : Map<string, Participant>    = new Map()

  constructor(id: string, capacity: number) {
    this.id       = id
    this.capacity = capacity
  }

  get size(): number { return this._participants.size }

  // Others see a participant id, never the session id, which identifies the viewer's connection.
  participants(): ParticipantView[] {
    return [...this._participants.values()].map(({ id, name, color, pose }) => ({ id, name, color, pose }))
  }

  bySession(sessionId: string): Participant | undefined { return this._participants.get(sessionId) }

  join(sessionId: string, name: string): JoinResult {
    if (this._participants.has(sessionId)) { return { ok: true, participant: this._participants.get(sessionId) as Participant } }
    if (this._participants.size >= this.capacity) { return { ok: false, reason: `room ${this.id} is full (${this.capacity})` } }
    const used = new Set([...this._participants.values()].map((p) => p.color))
    const color = PARTICIPANT_COLORS.find((c) => !used.has(c)) ?? PARTICIPANT_COLORS[this._participants.size % PARTICIPANT_COLORS.length]
    const participant: Participant = { id: uuidv4(), sessionId, name, color, lastPoseAt: 0 }
    this._participants.set(sessionId, participant)
    return { ok: true, participant }
  }

  leave(sessionId: string): Participant | undefined {
    const participant = this._participants.get(sessionId)
    this._participants.delete(sessionId)
    return participant
  }

  // False when the pose comes sooner than the participant's rate allows; the pose is then dropped.
  move(sessionId: string, pose: Pose, now: number, minIntervalMs: number): Participant | undefined {
    const participant = this._participants.get(sessionId)
    if (!participant || now - participant.lastPoseAt < minIntervalMs) { return undefined }
    participant.pose = pose
    participant.lastPoseAt = now
    return participant
  }
}
