import Selection from '../viewmodel/Selection'
import { isNodeRef } from '../viewmodel/refs'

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
 * @description Keeps the legacy focus and Selection in step in both directions. A change that only echoes the other
 *              side's state is ignored, so the two never loop.
 */

export default class SelectionBridge {

  private _off: Array<() => void>

  constructor(selection: Selection, legacy: LegacyFocus) {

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

  dispose(): void { this._off.forEach((off) => off()) }
}
