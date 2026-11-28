import { Mesh } from "three"
import { GraphNodeObject } from "../types/GraphNodeObject"
import GraphEntity from "./GraphEntity"
import NodeUrl from './NodeUrl'
import NodeDisplay from './NodeDisplay'
import NodeFocusedObserved from './observers/NodeFocusedObserved'
import NodeClickedObserved from './observers/NodeClickedObserved'
import NodeActiveObserved from './observers/NodeActiveObserved'
import { EntityConditions } from "../types/EntityConditions"
import { EntityType } from "../types/EntityType"
import IEntityConditionalCallback from "../domain/IEntityConditionalCallback"
import INodeConditionalCallback from "../domain/INodeConditionalCallback"
import { getActiveMaterial } from "./Utils"

/**
 * CONST
 */

const ID: EntityType = 'Node'

/**
 * Node
 *
 * @class
 * @extends {GraphEntity<Node, GraphNodeObject>}
 */

export default class Node extends GraphEntity<Node, GraphNodeObject> {

  public static TYPE_ID     : EntityType = ID

  private _graphObj         : GraphNodeObject

  private _urlNode          : NodeUrl | undefined

  private _value            : number | undefined

  private _height           : number | undefined

  private _display          : NodeDisplay | undefined

  private _clickedCB        : INodeConditionalCallback | undefined

  private _activeCBs        : IEntityConditionalCallback[] = []

  private _focusedCBs       : INodeConditionalCallback[] = []

  private _isDisplayVisible : boolean = false

  /**
   * constructor
   * 
   * @param {GraphNodeObject} node
   * @param {Scene} scene
   * @constructor
   */

  constructor(node: GraphNodeObject) {

    // Call abstract constructor
    super(node.__threeObj, node.id)

    // assign local reference to node object
    this._graphObj                        = node
    this._value                           = node.val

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

  get label(): string { return (this._graphObj.label) ? this._graphObj.label : this.defaultLabel }

  /**
   * height
   *
   * @type {number | undefined}
   */

  get height(): number | undefined {

    if (this._height === undefined) {
      const geometry = (this.object3D as Mesh | undefined)?.geometry
      if (geometry) {
        if (!geometry.boundingSphere) { geometry.computeBoundingSphere() }
        this._height = (geometry.boundingSphere?.radius) ? geometry.boundingSphere.radius * 2 : 20
      }
    }

    return this._height
  }

  /**
   * icon
   * 
   * @returns {string}
   */

  get icon(): string | undefined { return this._graphObj.icon }

  /**
   * value
   * 
   * @returns {number | undefined}
   */

  get value(): number | undefined { return this._value }

  /**
   * type
   * 
   * @returns {string | undefined}
   */

  get type(): string | undefined { return this._graphObj.type }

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
    this._setHighlight(true)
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
    this._setHighlight(false)
    return this._hideDisplay()
  }

  private _setHighlight(isActive: boolean): void {

    const obj = this._graphObj.__threeObj
    if (!obj) { return }

    obj.traverse((child: any) => {
      if (!child.isMesh || !child.material) { return }

      if (isActive && !child.userData.baseMaterial) {
        child.userData.baseMaterial = child.material
        child.material = getActiveMaterial(child.material)
      } else if (!isActive && child.userData.baseMaterial) {
        child.material = child.userData.baseMaterial
        delete child.userData.baseMaterial
      }
    })

    obj.scale.setScalar(isActive ? 1.3 : 1)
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
      this._display = new NodeDisplay(this, this._graphObj?.desc || this.label, this.label, this._urlNode.url, 'Node')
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
  
    const yOffest: number = (this.height!==undefined) ? this.height : 20

    const pos: Coords = {
      x: (this._graphObj.x) ? this._graphObj.x : 0,
      y: (this._graphObj.y) ? this._graphObj.y + yOffest: 0,
      z: (this._graphObj.z) ? this._graphObj.z : 0
    }

    this._hoverObj.position.set( pos.x, pos.y, pos.z )
  }

  /**
   * ############################################### PUBLIC
   */
  
  /**
   * getData
   * 
   * returns EventsGraph data as graph data
   * 
   * @returns {GraphNodeObject}
   */

  getData(): GraphNodeObject { return this._graphObj }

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
   * @param {GraphNodeObject} node
   * @returns {Node}
   */

  onHover(): Node {
    super.onHover()
    if (this._graphObj.__threeObj) {
      this._graphObj.__threeObj.traverse((child: any) => {
        if (child.isMesh && child.material && child.material.emissive) {
          child.material.emissive.setHex(0x333333)
        }
      })
    }
    return this
  }

  /**
   * onOut
   *
   * @param {GraphNodeObject} node
   * @returns {Node}
   */

  onOut(): Node {
    super.onOut()
    if (this._graphObj.__threeObj) {
      this._graphObj.__threeObj.traverse((child: any) => {
        if (child.isMesh && child.material && child.material.emissive) {
          child.material.emissive.setHex(0x000000)
        }
      })
    }
    return this
  }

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

  destroy(): Node {
    super.destroy()
    if (this._clickedCB) { NodeClickedObserved.removeOnUpdate(this._clickedCB) }
    this._activeCBs.forEach((cb) => NodeActiveObserved.removeOnUpdate(cb))
    this._focusedCBs.forEach((cb) => NodeFocusedObserved.removeOnUpdate(cb))
    this._display?.destroy()
    this._urlNode?.destroy()
    return this
  }
}