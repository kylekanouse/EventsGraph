import { Group, Vector3 } from 'three'
import SpriteText from 'three-spritetext'
import SceneStore, { NODE_LIVE, Slot, stateCode } from '../scene/SceneStore'
import { ACTIVE_SCALE, HALO_EXTENT } from './NodeLayer'

export const LABEL_BUDGET: number = 64

const LABEL_COLOR: string = 'lavender',
      LABEL_HEIGHT: number = 3,
      LABEL_GAP: number = 2,
      REFRESH_MS: number = 250,
      // Labels keep their size up to this distance, then grow with it in steps, so they stay readable from afar.
      READABLE_DISTANCE: number = 150,
      SIZE_STEPS: number[] = [1, 1.5, 2, 3, 4],
      STATE_ACTIVE: number = stateCode('active'),
      STATE_HIDDEN: number = stateCode('hidden'),
      // A label's width for each character, in label heights; generous, so near misses count as overlaps.
      CHAR_WIDTH: number = 0.6,
      // How many more of the nearest nodes are considered than there is room for, so overlapping ones can give way.
      CANDIDATES: number = 4

// Where a point in the scene falls on screen, in units of half the screen's height, x to the right and y up; undefined
// when it is behind the camera.
export type ScreenProjection = (x: number, y: number, z: number) => [number, number] | undefined

interface Box { x: number, y: number, w: number, h: number }

const overlaps = (a: Box, b: Box): boolean => Math.abs(a.x - b.x) < a.w + b.w && Math.abs(a.y - b.y) < a.h + b.h

// The smallest step that keeps a label at least as large on screen as it is at READABLE_DISTANCE.
export const labelScale = (distance: number): number =>
  SIZE_STEPS.find((step) => distance <= READABLE_DISTANCE * step) ?? SIZE_STEPS[SIZE_STEPS.length - 1]

/**
 * LabelLayer
 *
 * @description At most LABEL_BUDGET node labels: the hovered node, active nodes, emphasised nodes (most first), then
 *              the nodes nearest the camera. Given where points fall on screen, an emphasised or nearest node's
 *              label gives way to one already chosen that it would overlap, so crowded nodes are labelled in turn
 *              by priority instead of on top of each other; the hovered and active nodes always keep theirs.
 *              Sprites are pooled and only re-rendered when their text changes.
 */

export default class LabelLayer {

  readonly group          : Group                       = new Group()

  private _budget         : number

  private _pool           : SpriteText[]                = []

  private _assigned       : Slot[]                      = []

  private _lastChoiceAt   : number                      = -Infinity

  private _dirty          : boolean                     = true

  private _camera         : Vector3                     = new Vector3()

  constructor(budget: number = LABEL_BUDGET) {
    this._budget = budget
    this.group.name = 'eg-label-layer'
  }

  get count(): number { return this._assigned.length }

  invalidate(): void { this._dirty = true }

  private _height(positions: Float32Array, slot: Slot): number {
    return LABEL_HEIGHT * labelScale(Math.hypot(positions[slot * 3] - this._camera.x, positions[slot * 3 + 1] - this._camera.y, positions[slot * 3 + 2] - this._camera.z))
  }

  private _lift(store: SceneStore, slot: Slot, height: number): number {
    return store.nodeSize[slot] * (store.nodeState[slot] === STATE_ACTIVE ? ACTIVE_SCALE * HALO_EXTENT : 1) + LABEL_GAP + height / 2
  }

  private _box(store: SceneStore, positions: Float32Array, slot: Slot, screen: ScreenProjection): Box | undefined {
    const height = this._height(positions, slot),
          x = positions[slot * 3], y = positions[slot * 3 + 1] + this._lift(store, slot, height), z = positions[slot * 3 + 2],
          centre = screen(x, y, z), top = screen(x, y + height / 2, z)
    if (!centre || !top) { return undefined }
    const h = Math.abs(top[1] - centre[1])
    return { x: centre[0], y: centre[1], h, w: h * CHAR_WIDTH * [...(store.nodeAt(slot)?.label ?? '')].length }
  }

  private _choose(store: SceneStore, positions: Float32Array, hovered: Slot | undefined, screen: ScreenProjection | undefined): Slot[] {

    const chosen: Slot[] = [],
          taken = new Set<Slot>(),
          boxes: Box[] = [],
          camera = this._camera,
          labelled = (slot: Slot): boolean =>
            (store.nodeFlags[slot] & NODE_LIVE) !== 0 && store.nodeState[slot] !== STATE_HIDDEN && !!store.nodeAt(slot)?.label

    const take = (slot: Slot, yields: boolean = true): void => {
      if (chosen.length >= this._budget || taken.has(slot) || !labelled(slot)) { return }
      const box = screen ? this._box(store, positions, slot, screen) : undefined
      if (box && yields && boxes.some((other) => overlaps(box, other))) { return }
      if (box) { boxes.push(box) }
      chosen.push(slot)
      taken.add(slot)
    }

    if (hovered !== undefined) { take(hovered, false) }

    for (let slot = 0; slot < store.nodeHighWater; slot++) {
      if (store.nodeState[slot] === STATE_ACTIVE) { take(slot, false) }
    }

    const emphasised: Slot[] = []
    for (let slot = 0; slot < store.nodeHighWater; slot++) {
      if (store.nodeEmphasis[slot] > 0 && labelled(slot)) { emphasised.push(slot) }
    }
    emphasised.sort((a, b) => store.nodeEmphasis[b] - store.nodeEmphasis[a]).forEach((slot) => take(slot))

    if (chosen.length >= this._budget) { return chosen }

    const room = (this._budget - chosen.length) * (screen ? CANDIDATES : 1),
          nearest: Array<{ slot: Slot, d: number }> = []

    for (let slot = 0; slot < store.nodeHighWater; slot++) {
      if (taken.has(slot) || !labelled(slot)) { continue }
      const dx = positions[slot * 3] - camera.x, dy = positions[slot * 3 + 1] - camera.y, dz = positions[slot * 3 + 2] - camera.z,
            d = dx * dx + dy * dy + dz * dz
      if (nearest.length === room && d >= nearest[room - 1].d) { continue }
      let i = nearest.length
      while (i > 0 && nearest[i - 1].d > d) { i-- }
      nearest.splice(i, 0, { slot, d })
      if (nearest.length > room) { nearest.pop() }
    }

    nearest.forEach(({ slot }) => take(slot))

    return chosen
  }

  private _sprite(index: number): SpriteText {
    let sprite = this._pool[index]
    if (!sprite) {
      sprite = new SpriteText('')
      sprite.color = LABEL_COLOR
      sprite.textHeight = LABEL_HEIGHT
      this._pool[index] = sprite
      this.group.add(sprite)
    }
    return sprite
  }

  // Which nodes get labels is chosen a few times a second; their positions follow every frame.
  sync(store: SceneStore, positions: Float32Array, hovered: Slot | undefined, camera: Vector3 | undefined, nowMs: number, screen?: ScreenProjection): void {

    if (camera) { this._camera.copy(camera) }

    if (this._dirty || nowMs - this._lastChoiceAt >= REFRESH_MS) {
      this._assigned = this._choose(store, positions, hovered, screen)
      this._lastChoiceAt = nowMs
      this._dirty = false
    }

    this._assigned.forEach((slot: Slot, i: number): void => {
      const sprite = this._sprite(i),
            text = store.nodeAt(slot)?.label || '',
            height = this._height(positions, slot),
            lift = this._lift(store, slot, height)
      if (sprite.text !== text) { sprite.text = text }
      if (sprite.textHeight !== height) { sprite.textHeight = height }
      sprite.position.set(positions[slot * 3], positions[slot * 3 + 1] + lift, positions[slot * 3 + 2])
      sprite.visible = true
    })

    for (let i = this._assigned.length; i < this._pool.length; i++) { this._pool[i].visible = false }
  }

  dispose(): void {
    this._pool.forEach((sprite: SpriteText) => { sprite.material.map?.dispose(); sprite.material.dispose() })
    this._pool = []
    this.group.removeFromParent()
  }
}
