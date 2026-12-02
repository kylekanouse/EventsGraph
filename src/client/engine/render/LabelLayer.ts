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
      STATE_HIDDEN: number = stateCode('hidden')

// The smallest step that keeps a label at least as large on screen as it is at READABLE_DISTANCE.
export const labelScale = (distance: number): number =>
  SIZE_STEPS.find((step) => distance <= READABLE_DISTANCE * step) ?? SIZE_STEPS[SIZE_STEPS.length - 1]

/**
 * LabelLayer
 *
 * @description At most LABEL_BUDGET node labels: the hovered node, active nodes, emphasised nodes (most first), then
 *              the nodes nearest the camera.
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

  private _choose(store: SceneStore, positions: Float32Array, hovered: Slot | undefined, camera: Vector3): Slot[] {

    const chosen: Slot[] = [],
          taken = new Set<Slot>(),
          labelled = (slot: Slot): boolean =>
            (store.nodeFlags[slot] & NODE_LIVE) !== 0 && store.nodeState[slot] !== STATE_HIDDEN && !!store.nodeAt(slot)?.label

    const take = (slot: Slot): void => {
      if (chosen.length < this._budget && !taken.has(slot) && labelled(slot)) { chosen.push(slot); taken.add(slot) }
    }

    if (hovered !== undefined) { take(hovered) }

    for (let slot = 0; slot < store.nodeHighWater; slot++) {
      if (store.nodeState[slot] === STATE_ACTIVE) { take(slot) }
    }

    const emphasised: Slot[] = []
    for (let slot = 0; slot < store.nodeHighWater; slot++) {
      if (store.nodeEmphasis[slot] > 0 && labelled(slot)) { emphasised.push(slot) }
    }
    emphasised.sort((a, b) => store.nodeEmphasis[b] - store.nodeEmphasis[a]).forEach(take)

    if (chosen.length >= this._budget) { return chosen }

    const room = this._budget - chosen.length,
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
  sync(store: SceneStore, positions: Float32Array, hovered: Slot | undefined, camera: Vector3 | undefined, nowMs: number): void {

    if (camera) { this._camera.copy(camera) }

    if (this._dirty || nowMs - this._lastChoiceAt >= REFRESH_MS) {
      this._assigned = this._choose(store, positions, hovered, this._camera)
      this._lastChoiceAt = nowMs
      this._dirty = false
    }

    this._assigned.forEach((slot: Slot, i: number): void => {
      const sprite = this._sprite(i),
            text = store.nodeAt(slot)?.label || '',
            height = LABEL_HEIGHT * labelScale(Math.hypot(positions[slot * 3] - this._camera.x, positions[slot * 3 + 1] - this._camera.y, positions[slot * 3 + 2] - this._camera.z)),
            lift = store.nodeSize[slot] * (store.nodeState[slot] === STATE_ACTIVE ? ACTIVE_SCALE * HALO_EXTENT : 1) + LABEL_GAP + height / 2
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
