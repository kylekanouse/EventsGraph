import { BoxGeometry, Group, Mesh, MeshBasicMaterial, Object3D, Quaternion, SphereGeometry, Vector3 } from 'three'
import SpriteText from 'three-spritetext'
import { Participant, Pose, Transform } from './presence'

const HEAD_RADIUS: number = 3
const HAND_RADIUS: number = 1
const NAME_HEIGHT: number = 2
// How quickly an avatar catches up with its latest pose; poses arrive about ten times a second.
const SMOOTHING_MS: number = 80

const headGeometry = new SphereGeometry(HEAD_RADIUS, 20, 14)
const visorGeometry = new BoxGeometry(HEAD_RADIUS * 1.2, HEAD_RADIUS * 0.45, HEAD_RADIUS * 0.4)
const handGeometry = new SphereGeometry(HAND_RADIUS, 12, 8)
const visorMaterial = new MeshBasicMaterial({ color: 0x111122 })

interface Part {
  object: Object3D
  target?: Transform
}

interface Avatar {
  root: Group
  material: MeshBasicMaterial
  label: SpriteText
  head: Part
  left: Part
  right: Part
}

const position = new Vector3(), rotation = new Quaternion()

const approach = (part: Part, alpha: number): void => {
  if (!part.target) { part.object.visible = false; return }
  position.fromArray(part.target.p)
  rotation.fromArray(part.target.q)
  if (!part.object.visible) {
    part.object.position.copy(position)
    part.object.quaternion.copy(rotation)
    part.object.visible = true
    return
  }
  part.object.position.lerp(position, alpha)
  part.object.quaternion.slerp(rotation, alpha)
}

/**
 * AvatarLayer
 *
 * @description The other participants in a room, drawn at their poses: a head with a visor showing where they face,
 *              their name, and their hands when they have controllers.
 */

export default class AvatarLayer {

  readonly group          : Group                       = new Group()

  private _avatars        : Map<string, Avatar>         = new Map()

  constructor() {
    this.group.name = 'eg-room-avatars'
  }

  get size(): number { return this._avatars.size }

  private _create(participant: Participant): Avatar {

    const material = new MeshBasicMaterial({ color: participant.color })
    const head = new Group()
    const visor = new Mesh(visorGeometry, visorMaterial)
    visor.position.set(0, HEAD_RADIUS * 0.15, -HEAD_RADIUS * 0.85)
    head.add(new Mesh(headGeometry, material), visor)

    const label = new SpriteText(participant.name, NAME_HEIGHT, participant.color)
    label.position.set(0, HEAD_RADIUS + NAME_HEIGHT, 0)
    head.add(label)

    const left = new Mesh(handGeometry, material), right = new Mesh(handGeometry, material)
    const root = new Group()
    root.name = `eg-avatar-${participant.id}`
    ;[head, left, right].forEach((object) => { object.visible = false; root.add(object) })
    this.group.add(root)

    return { root, material, label, head: { object: head }, left: { object: left }, right: { object: right } }
  }

  upsert(participant: Participant): void {
    let avatar = this._avatars.get(participant.id)
    if (!avatar) { avatar = this._create(participant); this._avatars.set(participant.id, avatar) }
    if (participant.pose) { this.move(participant.id, participant.pose) }
  }

  move(id: string, pose: Pose): void {
    const avatar = this._avatars.get(id)
    if (!avatar) { return }
    avatar.head.target = pose.head
    avatar.left.target = pose.left
    avatar.right.target = pose.right
  }

  remove(id: string): void {
    const avatar = this._avatars.get(id)
    if (!avatar) { return }
    avatar.root.removeFromParent()
    avatar.material.dispose()
    avatar.label.material.map?.dispose()
    avatar.label.material.dispose()
    this._avatars.delete(id)
  }

  clear(): void { [...this._avatars.keys()].forEach((id) => this.remove(id)) }

  update(deltaMs: number): void {
    const alpha = 1 - Math.exp(-Math.max(0, deltaMs) / SMOOTHING_MS)
    this._avatars.forEach((avatar) => { approach(avatar.head, alpha); approach(avatar.left, alpha); approach(avatar.right, alpha) })
  }

  // Where an avatar's head is drawn now, for tests and tools.
  headPosition(id: string): Vector3 | undefined {
    const avatar = this._avatars.get(id)
    return avatar?.head.object.visible ? avatar.head.object.position.clone() : undefined
  }
}
