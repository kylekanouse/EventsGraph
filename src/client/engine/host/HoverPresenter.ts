import { Object3D } from 'three'
import SpriteText from 'three-spritetext'
import { createLinkLabel } from '../../lib/Utils'

/**
 * HoverPresenter
 *
 * @description One reused label for the hovered link
 */

export default class HoverPresenter {

  private _linkLabel    : SpriteText | undefined

  private _parent       : () => Object3D | undefined

  constructor(parent: () => Object3D | undefined) {
    this._parent  = parent
  }

  // One label is reused: disposing the scene's only sprite frees the sprite shader, and recompiling it on the next hover stalls the frame.
  linkLabel(text: string | undefined, x: number = 0, y: number = 0, z: number = 0): void {

    if (!text) {
      if (this._linkLabel) { this._linkLabel.visible = false }
      return
    }

    if (!this._linkLabel) {
      this._linkLabel = createLinkLabel(text)
      this._parent()?.add(this._linkLabel)
    } else if (this._linkLabel.text !== text) {
      this._linkLabel.text = text
    }

    if (!this._linkLabel.parent) { this._parent()?.add(this._linkLabel) }

    this._linkLabel.position.set(x, y, z)
    this._linkLabel.visible = true
  }

  get linkLabelVisible(): boolean { return !!this._linkLabel?.visible }

  dispose(): void {
    this._linkLabel?.removeFromParent()
    this._linkLabel = undefined
  }
}
