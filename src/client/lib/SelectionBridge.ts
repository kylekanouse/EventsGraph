import Selection from '../viewmodel/Selection'
import { EntityRef, isNodeRef } from '../viewmodel/refs'
import { PickTarget } from '../engine/scene/SceneRenderer'
import { PointerHandlers } from './NodeInteractionManager'

const refOf = (target: PickTarget | null): EntityRef | undefined => {
  if (!target) { return undefined }
  if (target.kind === 'node') { return { node: target.id } }
  return target.ends ? { link: { ...target.ends } } : undefined
}

// The legacy focus model: the camera tween and 3D controls follow it, and its pointer events report through it.
export interface LegacyFocus {
  onFocusChange(cb: (id: string, focused: boolean) => void): () => void
  focus(id: string): boolean
  blur(): void
  exists(id: string): boolean
}

/**
 * SelectionBridge
 *
 * @description Keeps the legacy focus and Selection in step in both directions, and turns pointer gestures the
 *              legacy entities do not handle (hover, links, empty space, double-click) into selection changes. A
 *              change that only echoes the other side's state is ignored, so the two never loop.
 */

export default class SelectionBridge implements PointerHandlers {

  private _off: Array<() => void>

  private _selection: Selection

  constructor(selection: Selection, legacy: LegacyFocus) {

    this._selection = selection

    this._off = [
      legacy.onFocusChange((id, focused) => {
        const selected = selection.state.selected
        if (focused) {
          selection.select({ node: id })
        } else if (selected && isNodeRef(selected) && selected.node === id && legacy.exists(id)) {
          selection.clear()
        }
      }),
      selection.subscribe((state) => {
        const selected = state.selected
        if (selected && isNodeRef(selected)) {
          legacy.focus(selected.node)
        } else {
          legacy.blur()
        }
      }),
    ]
  }

  hover(target: PickTarget | null): void { this._selection.hover(refOf(target)) }

  select(target: PickTarget | null, details: boolean): void {
    const ref = refOf(target)
    if (ref) { this._selection.select(ref, { details }) } else if (!target) { this._selection.clear() }
  }

  dispose(): void { this._off.forEach((off) => off()) }
}
