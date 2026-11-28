import { Object3D } from 'three'
import SpriteText from 'three-spritetext'
import { createLinkLabel } from '../../lib/Utils'

/**
 * HoverPresenter
 *
 * @description The hover tooltip (the two a-text elements under the camera) and one reused link label
 */

export default class HoverPresenter {

  private _element      : HTMLElement

  private _tooltips     : Element[] | undefined

  private _linkLabel    : SpriteText | undefined

  private _parent       : () => Object3D | undefined

  constructor(element: HTMLElement, parent: () => Object3D | undefined) {
    this._element = element
    this._parent  = parent
  }

  private _getTooltips(): Element[] {
    if (!this._tooltips || this._tooltips.length < 2) {
      const camera = this._element.querySelector('[camera]')
      this._tooltips = camera ? Array.from(camera.querySelectorAll(':scope > a-text')).slice(0, 2) : []
    }
    return this._tooltips
  }

  tooltip(label?: string, desc?: string): void {
    const [labelEl, descEl] = this._getTooltips()
    labelEl?.setAttribute('value', label || '')
    descEl?.setAttribute('value', desc || '')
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
