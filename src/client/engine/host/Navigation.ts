import { Group, Object3D, PerspectiveCamera, Vector3 } from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { IDENTITY_TRANSFORM, WorldTransform } from '../scene/SceneRenderer'
import { GrabStart, Point, floorHit, grabbed } from './grab'
import { aimAt } from './aim'
import { Pose, between, filmOffsetFor, visibleCover } from './lens'

export type DesktopMode = 'orbit' | 'fly'

export type HeadsetMode = 'grab' | 'teleport' | 'fly'

export interface HomePose {
  position: [number, number, number]
  target: [number, number, number]
}

type Entity = HTMLElement & { object3D?: Object3D, getObject3D?(name: string): Object3D | undefined, setAttribute(name: string, value: unknown): void }

export interface NavigationParts {
  scene: HTMLElement & { canvas?: HTMLCanvasElement }
  rig: Entity
  camera: Entity
  hands: Entity[]
  setWorld(transform: WorldTransform): void
  world(): WorldTransform
}

const MOVEMENT: Record<DesktopMode, string> = {
  orbit: 'drag to orbit · right-drag to pan · wheel to zoom',
  fly: 'mouse to look · WASD or arrows to move',
}

// Smaller changes between frames are rounding, not a person moving the camera.
const MOVED_DISTANCE: number = 1e-3

const TURNED_DOT: number = 1 - 1e-7

const point = (object: Object3D | undefined): Point => (object?.getWorldPosition(new Vector3()) ?? new Vector3()).toArray() as Point

/**
 * Navigation
 *
 * @description How the viewer moves. On a desktop: flying (the rig's own controls) or orbiting and panning about a
 *              target. In a headset: the view's frame puts the scene in the room, the grips grab, turn and scale it,
 *              and the thumbstick teleports to where the controller points on the floor.
 */

export default class Navigation {

  private _parts          : NavigationParts

  private _desktop        : DesktopMode               = 'fly'

  private _home           : HomePose | undefined

  private _headset        : HeadsetMode               = 'fly'

  private _frame          : WorldTransform | undefined

  private _orbit          : OrbitControls | undefined

  private _inHeadset      : boolean                   = false

  private _savedRig       : Vector3 | undefined

  private _focused        : boolean                   = true

  private _gripping       : Set<number>               = new Set()

  private _grab           : GrabStart | undefined

  private _travel         : { from: Pose, to: Pose, start: number, ms: number } | undefined

  private _inputListeners : Set<() => void>           = new Set()

  private _movementListeners : Set<(movement: string) => void> = new Set()

  private _uncovered      : { from: number, to: number } = { from: -Infinity, to: Infinity }

  private _lensKey        : string                    = ''

  private _seen           : { position: Vector3, direction: Vector3 } | undefined

  private _selfMoved      : boolean                   = false

  constructor(parts: NavigationParts) {
    this._parts = parts
    parts.scene.addEventListener('enter-vr', () => this._enterHeadset())
    parts.scene.addEventListener('exit-vr', () => this._exitHeadset())
    parts.hands.forEach((hand, i) => {
      hand.addEventListener('gripdown', () => this._grip(i, true))
      hand.addEventListener('gripup', () => this._grip(i, false))
      ;['thumbstickdown', 'trackpaddown'].forEach((event) => hand.addEventListener(event, () => this._teleport(i)))
    })
  }

  get orbiting(): boolean { return !!this._orbit }

  // How to move on a desktop as things are, in words for the person.
  get movement(): string { return MOVEMENT[this._desktop] }

  onMovement(listener: (movement: string) => void): () => void {
    this._movementListeners.add(listener)
    return (): void => { this._movementListeners.delete(listener) }
  }

  private _useDesktop(mode: DesktopMode): void {
    if (mode === this._desktop) { return }
    this._desktop = mode
    this._movementListeners.forEach((listener) => listener(this.movement))
  }

  // The three.js camera inside the camera entity. Orbiting moves it, not the entity: lookAt turns a camera's -z
  // towards the target but any other object's +z.
  private get _lens(): Object3D | undefined { return this._parts.camera.getObject3D?.('camera') }

  setDesktop(mode: DesktopMode, home: HomePose | undefined): void {
    this._travel = undefined
    this._useDesktop(mode)
    this._home = home
    if (!this._inHeadset) { this._applyDesktop() }
  }

  // Changes between orbiting and flying where the camera is, looking where it looks, rather than going home.
  switchDesktop(mode: DesktopMode): void {
    if (mode === this._desktop) { return }
    this._travel = undefined
    this._selfMoved = true
    this._useDesktop(mode)
    if (this._inHeadset) { return }
    const rig = this._parts.rig.object3D, entity = this._parts.camera.object3D, camera = this._lens, canvas = this._parts.scene.canvas
    if (!rig || !entity || !camera || !canvas || (mode === 'orbit' && !this._home)) { this._applyDesktop(); return }
    const from = camera.getWorldPosition(new Vector3())

    if (mode === 'orbit') {
      const reach = Math.max(1, from.distanceTo(new Vector3(...this._home!.target)))
      const target = from.clone().add(camera.getWorldDirection(new Vector3()).multiplyScalar(reach))
      this._controls(false)
      rig.position.set(0, 0, 0)
      entity.position.set(0, 0, 0)
      entity.rotation.set(0, 0, 0)
      camera.position.copy(from)
      if (!this._orbit) { this._orbit = new OrbitControls(camera as never, canvas) }
      this._orbit.target.copy(target)
      this._orbit.update()
      return
    }

    const target = this._orbit?.target.clone() ?? from.clone().add(camera.getWorldDirection(new Vector3()))
    this._stopOrbit()
    camera.position.set(0, 0, 0)
    camera.rotation.set(0, 0, 0)
    entity.position.set(0, 0, 0)
    rig.position.copy(from)
    this._controls(true)
    this._aim(entity, aimAt(from.toArray(), target.toArray()))
  }

  // The scene has the keyboard and mouse (not the HUD). Flying listens only then; orbiting always, since its
  // look-controls would otherwise take pointer lock and freeze the pointer it reads.
  setFocus(focused: boolean): void {
    this._focused = focused
    if (!this._inHeadset && !this._orbit) { this._controls(true) }
  }

  setHeadset(mode: HeadsetMode, frame: WorldTransform | undefined): void {
    this._headset = mode
    this._frame = frame
    if (this._inHeadset) { this._parts.setWorld(frame ?? IDENTITY_TRANSFORM) }
  }

  setHome(home: HomePose): void { this._home = home }

  // False in a headset. Stops where it is if the person moves the camera on the way.
  travel(pose: HomePose, ms: number): boolean {
    if (this._inHeadset) { return false }
    const from = this._current(pose.target)
    if (!from || ms <= 0) { this._applyDesktop(pose); return true }
    this._travel = { from, to: pose, start: performance.now(), ms }
    return true
  }

  // The desktop camera moving or turning when Navigation did not move it: a drag, a key, a gamepad, a touch or an
  // animation from elsewhere. A click that does not move the camera is not input.
  onInput(listener: () => void): () => void {
    this._inputListeners.add(listener)
    return (): void => { this._inputListeners.delete(listener) }
  }

  // Page x from which and to which nothing covers the scene; the desktop camera centres between them.
  setUncovered(from: number, to: number): void { this._uncovered = { from, to } }

  // Width over height of the part of the scene the camera centres on.
  visibleAspect(): number | undefined {
    const view = this._visible()
    if (!view) { return undefined }
    const { covered, size } = view
    return size.height > 0 ? (size.width - covered.left - covered.right) / size.height : undefined
  }

  home(): void {
    this._travel = undefined
    if (this._inHeadset) { this._parts.setWorld(this._frame ?? IDENTITY_TRANSFORM); return }
    this._applyDesktop()
  }

  // Puts the desktop camera at a pose, orbiting or flying as now, and keeps home where it was. False in a headset.
  look(pose: HomePose): boolean {
    if (this._inHeadset) { return false }
    this._travel = undefined
    this._applyDesktop(pose)
    return true
  }

  // Turns the orbit towards a point and brings the camera within `distance` of it. False when not orbiting.
  focus(target: Vector3, distance: number): boolean {
    const orbit = this._orbit, camera = this._lens
    if (!orbit || !camera) { return false }
    this._travel = undefined
    this._selfMoved = true
    const away = camera.position.clone().sub(orbit.target).normalize().multiplyScalar(distance)
    orbit.target.copy(target)
    camera.position.copy(target).add(away)
    orbit.update()
    return true
  }

  tick(): void {
    this._fitLens()
    this._watch()
    this._step()
    this._remember()
    if (!this._grab || this._headset !== 'grab') { return }
    const hands = [...this._gripping].sort().map((i) => point(this._parts.hands[i].object3D))
    this._parts.setWorld(grabbed(this._grab, hands))
  }

  dispose(): void {
    this._stopOrbit()
    this._inputListeners.clear()
    this._movementListeners.clear()
  }

  // Compares the camera with where the last tick left it; Navigation's own moves since then set _selfMoved.
  private _watch(): void {
    const seen = this._seen, camera = this._lens
    if (!seen || !camera || this._inHeadset || this._selfMoved) { return }
    const moved = camera.getWorldPosition(new Vector3()).distanceTo(seen.position) > MOVED_DISTANCE
    const turned = camera.getWorldDirection(new Vector3()).dot(seen.direction) < TURNED_DOT
    if (!moved && !turned) { return }
    this._travel = undefined
    this._inputListeners.forEach((listener) => listener())
  }

  private _remember(): void {
    const camera = this._lens
    this._selfMoved = false
    this._seen = camera && !this._inHeadset ? { position: camera.getWorldPosition(new Vector3()), direction: camera.getWorldDirection(new Vector3()) } : undefined
  }

  // Flying has no target, so one is made ahead of the camera as far away as `towards`.
  private _current(towards: Point): Pose | undefined {
    const camera = this._lens
    if (!camera) { return undefined }
    const position = camera.getWorldPosition(new Vector3())
    if (this._orbit) { return { position: position.toArray() as Point, target: this._orbit.target.toArray() as Point } }
    const reach = Math.max(1, position.distanceTo(new Vector3(...towards)))
    return { position: position.toArray() as Point, target: position.clone().add(camera.getWorldDirection(new Vector3()).multiplyScalar(reach)).toArray() as Point }
  }

  private _step(): void {
    const travel = this._travel
    if (!travel) { return }
    if (this._inHeadset) { this._travel = undefined; return }
    const t = (performance.now() - travel.start) / travel.ms
    this._place(t >= 1 ? travel.to : between(travel.from, travel.to, t))
    if (t >= 1) { this._travel = undefined }
  }

  private _place(pose: Pose): void {
    const rig = this._parts.rig.object3D, entity = this._parts.camera.object3D, camera = this._lens
    if (!rig || !entity || !camera) { return }
    if (this._orbit) {
      camera.position.set(...pose.position)
      this._orbit.target.set(...pose.target)
      this._orbit.update()
      return
    }
    entity.position.set(0, 0, 0)
    rig.position.set(...pose.position)
    this._aim(entity, aimAt(pose.position, pose.target))
  }

  // The canvas may be wider than the window, so what lies past the window's edges counts as covered too.
  private _visible(): { covered: { left: number, right: number }, size: { width: number, height: number } } | undefined {
    const canvas = this._parts.scene.canvas
    if (!canvas) { return undefined }
    const rect = canvas.getBoundingClientRect(), size = { width: rect.width, height: rect.height }
    if (this._inHeadset) { return { covered: { left: 0, right: 0 }, size } }
    const from = Math.max(rect.left, 0, this._uncovered.from), to = Math.min(rect.right, window.innerWidth, this._uncovered.to)
    return { covered: visibleCover({ left: from - rect.left, right: rect.right - to }, size), size }
  }

  // Off in a headset, where the session sets the projection.
  private _fitLens(): void {
    const camera = this._lens as PerspectiveCamera | undefined, view = this._visible()
    if (!camera?.isPerspectiveCamera || !view) { return }
    const { covered, size } = view
    const key = `${covered.left},${covered.right},${size.width},${size.height},${camera.aspect},${camera.fov},${camera.zoom}`
    if (key === this._lensKey) { return }
    this._lensKey = key
    camera.filmOffset = filmOffsetFor(covered, size, camera)
    camera.updateProjectionMatrix()
  }

  private _controls(wanted: boolean): void {
    const enabled = wanted && this._focused
    this._parts.camera.setAttribute('look-controls', { enabled })
    this._parts.camera.setAttribute('wasd-controls', { enabled })
    this._parts.rig.setAttribute('movement-controls', { enabled: wanted })
  }

  private _stopOrbit(): void {
    this._orbit?.dispose()
    this._orbit = undefined
  }

  private _applyDesktop(pose: HomePose | undefined = this._home): void {
    const rig = this._parts.rig.object3D as Group | undefined, entity = this._parts.camera.object3D, camera = this._lens
    if (!rig || !entity || !camera) { return }
    this._selfMoved = true

    if (this._desktop === 'orbit' && pose) {
      const canvas = this._parts.scene.canvas
      if (!canvas) {
        this._parts.scene.addEventListener('renderstart', () => { if (!this._inHeadset) { this._applyDesktop(pose) } }, { once: true })
        return
      }
      this._controls(false)
      rig.position.set(0, 0, 0)
      entity.position.set(0, 0, 0)
      entity.rotation.set(0, 0, 0)
      camera.position.set(...pose.position)
      if (!this._orbit) { this._orbit = new OrbitControls(camera as never, canvas) }
      this._orbit.target.set(...pose.target)
      this._orbit.update()
      return
    }

    if (this._orbit) {
      rig.position.add(camera.position)
      camera.position.set(0, 0, 0)
      camera.rotation.set(0, 0, 0)
      this._stopOrbit()
    }
    this._controls(true)
    if (pose) {
      rig.position.set(...pose.position)
      this._aim(entity, aimAt(pose.position, pose.target))
    }
  }

  // look-controls rewrites the camera's rotation from its own pitch and yaw every frame it is enabled.
  private _aim(entity: Object3D, { pitch, yaw }: { pitch: number, yaw: number }): void {
    const look = (this._parts.camera as Entity & { components?: Record<string, { pitchObject?: Object3D, yawObject?: Object3D }> }).components?.['look-controls']
    if (look?.pitchObject && look.yawObject) {
      look.pitchObject.rotation.x = pitch
      look.yawObject.rotation.y = yaw
    }
    entity.rotation.set(pitch, yaw, 0)
  }

  private _enterHeadset(): void {
    this._inHeadset = true
    this._travel = undefined
    if (this._orbit) {
      this._lens?.position.set(0, 0, 0)
      this._lens?.rotation.set(0, 0, 0)
      this._stopOrbit()
    }
    if (!this._frame) { return }
    const rig = this._parts.rig.object3D
    this._savedRig = rig?.position.clone()
    rig?.position.set(0, 0, 0)
    this._parts.camera.object3D?.position.set(0, 0, 0)
    this._parts.rig.setAttribute('movement-controls', { enabled: this._headset === 'fly' })
    this._parts.setWorld(this._frame)
  }

  private _exitHeadset(): void {
    this._inHeadset = false
    this._gripping.clear()
    this._grab = undefined
    this._parts.setWorld(IDENTITY_TRANSFORM)
    if (this._savedRig) { this._parts.rig.object3D?.position.copy(this._savedRig) }
    this._savedRig = undefined
    this._applyDesktop()
  }

  private _grip(hand: number, down: boolean): void {
    if (!this._inHeadset || this._headset !== 'grab') { return }
    if (down) { this._gripping.add(hand) } else { this._gripping.delete(hand) }
    const hands = [...this._gripping].sort().map((i) => point(this._parts.hands[i].object3D))
    this._grab = hands.length ? { world: this._parts.world(), hands } : undefined
  }

  private _teleport(hand: number): void {
    if (!this._inHeadset || this._headset === 'fly') { return }
    const controller = this._parts.hands[hand].object3D, rig = this._parts.rig.object3D, head = this._parts.camera.object3D
    if (!controller || !rig || !head) { return }
    const forward = controller.getWorldDirection(new Vector3()).negate()
    const hit = floorHit(point(controller), forward.toArray() as Point)
    if (!hit) { return }
    const at = point(head)
    rig.position.x += hit[0] - at[0]
    rig.position.z += hit[2] - at[2]
  }
}
