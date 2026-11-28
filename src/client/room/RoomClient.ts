import { Object3D, Quaternion, Vector3 } from 'three'
import { Socket } from 'socket.io-client'
import AvatarLayer from './AvatarLayer'
import { Participant, Pose, Transform } from './presence'

const COMPONENT: string = 'eg-room'
const SEND_INTERVAL_MS: number = 100
const HEARTBEAT_MS: number = 2000
const MIN_MOVE: number = 0.02
const MIN_TURN: number = 0.005

export interface RoomState {
  room?: string
  you?: Participant
  participants: Participant[]
  error?: string
}

type JoinAnswer = { ok: true, room: string, you: Participant, participants: Participant[] } | { ok: false, reason: string }

interface RoomElement extends HTMLElement { egRoom?: RoomClient }

const registerComponent = (): void => {
  const aframe = (globalThis as unknown as { AFRAME?: any }).AFRAME
  if (!aframe || aframe.components[COMPONENT]) { return }
  aframe.registerComponent(COMPONENT, {
    tick(this: { el: any }, time: number, timeDelta: number): void { (this.el as RoomElement).egRoom?.tick(time, timeDelta) },
  })
}

const transformOf = (object: Object3D): Transform => {
  const p = object.getWorldPosition(new Vector3()), q = object.getWorldQuaternion(new Quaternion())
  return { p: [p.x, p.y, p.z], q: [q.x, q.y, q.z, q.w] }
}

const distance = (a: Transform, b: Transform): number => Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1], a.p[2] - b.p[2])

const turn = (a: Transform, b: Transform): number => 1 - Math.abs(a.q[0] * b.q[0] + a.q[1] * b.q[1] + a.q[2] * b.q[2] + a.q[3] * b.q[3])

/**
 * RoomClient
 *
 * @description This viewer's side of a room: joining and leaving, sending its own pose from A-Frame's loop (which
 *              keeps running in WebXR), and drawing the others. Only presence goes through it; the graph stays the
 *              viewer's own.
 */

export default class RoomClient {

  readonly avatars        : AvatarLayer                 = new AvatarLayer()

  private _socket         : Socket

  private _state          : RoomState                   = { participants: [] }

  private _listeners      : Set<(state: RoomState) => void> = new Set()

  private _name           : string | undefined

  private _element        : RoomElement | undefined

  private _lastSent       : Pose | undefined

  private _lastSentAt     : number                      = 0

  constructor(socket: Socket) {
    this._socket = socket
    registerComponent()

    socket.on('participantJoined', (participant: Participant): void => {
      this.avatars.upsert(participant)
      this._set({ participants: [...this._state.participants.filter((p) => p.id !== participant.id), participant] })
    })
    socket.on('participantMoved', ({ id, pose }: { id: string, pose: Pose }): void => { this.avatars.move(id, pose) })
    socket.on('participantLeft', ({ id }: { id: string }): void => {
      this.avatars.remove(id)
      this._set({ participants: this._state.participants.filter((p) => p.id !== id) })
    })
    // A reconnect is a new session on the server, so the room is joined again.
    socket.on('connect', (): void => { if (this._state.room) { void this.join(this._state.room, this._name) } })
  }

  get state(): RoomState { return this._state }

  onChange(listener: (state: RoomState) => void): () => void {
    this._listeners.add(listener)
    return (): void => { this._listeners.delete(listener) }
  }

  private _set(change: Partial<RoomState>): void {
    this._state = { ...this._state, ...change }
    this._listeners.forEach((listener) => listener(this._state))
  }

  private _attach(): boolean {
    if (this._element?.isConnected) { return true }
    const scene = document.querySelector('a-scene') as (HTMLElement & { object3D?: Object3D }) | null
    if (!scene) { return false }
    const element = document.createElement('a-entity') as RoomElement
    element.egRoom = this
    element.setAttribute(COMPONENT, '')
    scene.appendChild(element)
    this._element = element
    const attach = (): void => { (element as unknown as { object3D: Object3D }).object3D.add(this.avatars.group) }
    if ((element as unknown as { object3D?: Object3D }).object3D) { attach() } else { element.addEventListener('loaded', attach, { once: true }) }
    return true
  }

  private _pose(): Pose | undefined {
    const camera = (globalThis as unknown as { AFRAME?: any }).AFRAME?.scenes?.[0]?.camera as Object3D | undefined
    if (!camera) { return undefined }
    const pose: Pose = { head: transformOf(camera) }
    document.querySelectorAll('[laser-controls]').forEach((el: any) => {
      if (!el.components?.['tracked-controls']) { return }
      const hand = String(el.getAttribute('laser-controls')?.hand ?? '').includes('left') ? 'left' : 'right'
      pose[hand] = transformOf(el.object3D)
    })
    return pose
  }

  async join(room: string, name?: string): Promise<JoinAnswer> {

    if (!this._attach()) {
      const answer = { ok: false as const, reason: 'the scene is not ready' }
      this._set({ error: answer.reason })
      return answer
    }

    this._name = name
    const answer = await this._socket.emitWithAck('joinRoom', { room, name }) as JoinAnswer
    this.avatars.clear()

    if (!answer.ok) {
      this._set({ room: undefined, you: undefined, participants: [], error: answer.reason })
      return answer
    }

    answer.participants.forEach((participant) => this.avatars.upsert(participant))
    this._lastSent = undefined
    this._set({ room: answer.room, you: answer.you, participants: answer.participants, error: undefined })
    return answer
  }

  async leave(): Promise<void> {
    this._set({ room: undefined, you: undefined, participants: [], error: undefined })
    this.avatars.clear()
    await this._socket.emitWithAck('leaveRoom', {})
  }

  tick(time: number, deltaMs: number): void {

    this.avatars.update(deltaMs)
    if (!this._state.room || time - this._lastSentAt < SEND_INTERVAL_MS) { return }

    const pose = this._pose()
    if (!pose) { return }

    const last = this._lastSent
    const moved = !last || distance(last.head, pose.head) > MIN_MOVE || turn(last.head, pose.head) > MIN_TURN
      || !!pose.left !== !!last.left || !!pose.right !== !!last.right
      || (pose.left !== undefined && last.left !== undefined && distance(last.left, pose.left) > MIN_MOVE)
      || (pose.right !== undefined && last.right !== undefined && distance(last.right, pose.right) > MIN_MOVE)

    if (!moved && time - this._lastSentAt < HEARTBEAT_MS) { return }

    this._socket.emit('pose', pose)
    this._lastSent = pose
    this._lastSentAt = time
  }
}
