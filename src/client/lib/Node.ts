import { Vector3 } from "three"
import { NodeHandle, SceneRenderer } from "../engine/scene/SceneRenderer"
import GraphEntity from "./GraphEntity"
import NodeUrl from './NodeUrl'
import NodeDisplay from './NodeDisplay'
import NodeFocusedObserved from './observers/NodeFocusedObserved'
import NodeClickedObserved from './observers/NodeClickedObserved'
import NodeActiveObserved from './observers/NodeActiveObserved'
import EGNodeFocusedObserved from './observers/EGNodeFocusedObserved'
import { EntityConditions } from "../types/EntityConditions"
import { EntityType } from "../types/EntityType"
import IEntityConditionalCallback from "../domain/IEntityConditionalCallback"
import INodeConditionalCallback from "../domain/INodeConditionalCallback"

/**
 * CONST
 */

const ID: EntityType = 'Node'

/**
 * Node
 *
 * @class
 * @description Interaction-side view of one scene node, addressed by id through its renderer handle
 * @extends {GraphEntity<Node, NodeHandle>}
 */

export default class Node extends GraphEntity<Node, NodeHandle> {

  public static TYPE_ID     : EntityType = ID

  private _handle           : NodeHandle

  private _renderer         : SceneRenderer

  private _urlNode          : NodeUrl | undefined

  private _display          : NodeDisplay | undefined

  private _clickedCB        : INodeConditionalCallback | undefined

  private _activeCBs        : IEntityConditionalCallback[] = []

  private _focusedCBs       : INodeConditionalCallback[] = []

  private _isDisplayVisible : boolean = false

  /**
   * constructor
   *
   * @param {NodeHandle} handle
   * @param {SceneRenderer} renderer
   * @constructor
   */

  constructor(handle: NodeHandle, renderer: SceneRenderer) {

    super(handle.id)

    this._handle    = handle
    this._renderer  = renderer

    this._initNode()
  }

  /**
   * ############################################### GETTER / SETTER
   */

  get entityTypeID(): EntityType {
    return Node.TYPE_ID
  }

  /**
   * defaultLabel
   * 
   * @returns {string}
   */

  get defaultLabel(): string { return ID + " " + this.id }

  /**
   * label
   *
   * @type {string}
   */

  get label(): string { return this._handle.label || this.defaultLabel }

  /**
   * height
   *
   * @type {number | undefined}
   */

  get height(): number { return this._handle.radius() * 2 }

  /**
   * icon
   * 
   * @returns {string}
   */

  get icon(): string | undefined { return this._handle.icon }

  /**
   * value
   * 
   * @returns {number | undefined}
   */

  get value(): number | undefined { return this._handle.val }

  /**
   * type
   * 
   * @returns {string | undefined}
   */

  get type(): string | undefined { return this._handle.kind }

  get desc(): string | undefined { return this._handle.desc }

  get url(): string | undefined { return this._handle.url }

  /**
   * isActive
   *
   * @returns {boolean}
   */

  get isActive(): boolean { return this._isActive }

  /**
   * ############################################### PRIVATE
   */

  /**
   * _activateNode
   *
   * @private
   * @returns {Node}
   */

  private _activateNode(): Node {
    this._renderer.setNodeState(this.id.toString(), 'active')
    return this._displayVisible()
  }

  /**
   * _blurredNode
   *
   * @returns {Node}
   */

  private _blurrNode(): Node { return this }

  /**
   * _deactivateNode
   *
   * @private
   * @returns {Node} 
   */

  private _deactivateNode(): Node {
    this._renderer.setNodeState(this.id.toString(), 'default')
    return this._hideDisplay()
  }

  /**
   * _displayVisible
   *
   * @returns 
   */

  private _displayVisible(): Node {
    
    if (this._isDisplayVisible) { return this }

    if (!this._urlNode) {
      this._urlNode = new NodeUrl( this )
    }

    if (!this._display) {
      this._display = new NodeDisplay(this, this.desc || this.label, this.label, this._urlNode.url, 'Node')
    }

    this._urlNode.addToStage()
    this._display.addToStage()
    this._isDisplayVisible = true

    return this
  }

  /**
   * _onFocused
   *
   * @returns {Node}
   */

  private _focusNode(): Node { return this }

  /**
   * _hideDisplay
   *
   * @private
   */

  private _hideDisplay(): Node {
    if (!this._isDisplayVisible) { return this }

    this._urlNode?.removeFromStage()
    this._display?.removeFromStage()
    this._isDisplayVisible = false

    return this
  }

  /**
   * _initNode
   */

  private _initNode(): void {
  
    // Setup ID condition for callbacks
    const idCondition: EntityConditions = {id: this.id.toString()}

    this._clickedCB = {cb: this._onClick.bind(this), conditions: idCondition}

    this._activeCBs = [
      { cb: this._activateNode.bind(this), conditions: {...idCondition, ...{isActive: true}} },
      { cb: this._deactivateNode.bind(this), conditions: {...idCondition, ...{isActive: false}} },
    ]

    this._focusedCBs = [
      { cb: this._focusNode.bind(this), conditions: {...idCondition, ...{isFocused: true}} },
      { cb: this._blurrNode.bind(this), conditions: {...idCondition, ...{isFocused: false}} },
    ]

    NodeClickedObserved.onUpdate(this._clickedCB)
    this._activeCBs.forEach((cb) => NodeActiveObserved.onUpdate(cb))
    this._focusedCBs.forEach((cb) => NodeFocusedObserved.onUpdate(cb))
  }

  /**
   * _onClick
   *
   * @param {MouseEvent} event
   */

  private _onClick(event: MouseEvent): void {}

  /**
   * _updateHoverPosition
   *
   * @protected
   */

  protected _updateHoverPosition(): void {

    if (!this._hoverObj) { return }
  
    const pos = this.position()
    if (!pos) { return }

    this._hoverObj.position.set( pos.x, pos.y + this.height, pos.z )
  }

  /**
   * ############################################### PUBLIC
   */
  
  /**
   * getData
   * 
   * @returns {NodeHandle}
   */

  getData(): NodeHandle { return this._handle }

  /**
   * position
   *
   * @param {Vector3} out
   * @returns {Vector3 | null}
   */

  position(out?: Vector3): Vector3 | null { return this._handle.position(out) }

  /**
   * onBlurred
   *
   * @returns {Node}
   */

  onBlurred(): Node { super.onBlurred(); return this }

  /**
   * onClick
   *
   * @param {MouseEvent} event
   */

  onClick(event?: MouseEvent): Node { super.onClick(event); return this }

  /**
   * onDblClick
   *
   * @param {MouseEvent} event
   * @returns 
   */

  onDblClick(event?: MouseEvent): Node { super.onDblClick(event); return this }

  /**
   * onFocused
   *
   * @returns {Node}
   */

  onFocused(): Node { super.onFocused(); return this }

  /**
   * onHover
   *
   * @returns {Node}
   */

  onHover(): Node { super.onHover(); return this }

  /**
   * onOut
   *
   * @returns {Node}
   */

  onOut(): Node { super.onOut(); return this }

  /**
   * activate
   *
   * @returns {Node}
   */

  activate(): Node { super.activate(); return this }

  /**
   * onDeactivate
   *
   * @returns {Node}
   */

  deactivate(): Node { super.deactivate(); return this }

  // A focused node that leaves the scene would otherwise stay the focused one.
  destroy(): Node {
    if (EGNodeFocusedObserved.node === this) { this.onBlurred() }
    super.destroy()
    if (this._clickedCB) { NodeClickedObserved.removeOnUpdate(this._clickedCB) }
    this._activeCBs.forEach((cb) => NodeActiveObserved.removeOnUpdate(cb))
    this._focusedCBs.forEach((cb) => NodeFocusedObserved.removeOnUpdate(cb))
    this._display?.destroy()
    this._urlNode?.destroy()
    return this
  }
}