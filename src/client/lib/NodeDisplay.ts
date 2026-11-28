  /// <reference path='../types/index.d.ts' />
import Entity from "./Entity"
import Node from "./Node"
import VRPanel from './VRPanel'
import { Box3 } from "three"
import { EntityType } from "../types/EntityType"

/**
 * CONST
 */

const ID: EntityType = 'NodeDisplay'

/**
 * NodeDisplay
 *
 * @class
 * @extends {Entity<NodeDisplay>}
 */

export default class NodeDisplay extends Entity<NodeDisplay> {

  public static TYPE_ID           : EntityType                = ID

  private _node                   : Node

  private _box                    : Box3 | undefined


  /**
   * @constructor
   * @param {Node} node
   * @param {Scene} scene
   */

  constructor( node: Node, content: string, title?: string, imageUrl?: string, caption?: string ) {

    // Call parent constructor
    super( 
          new VRPanel(content, title, imageUrl, caption),
          node.id.toString().concat('-' + ID)
        )

    // Get internal reference to node object
    this._node  = node


  }

  /**
   * entityTypeID
   */

  get entityTypeID(): EntityType {
    return NodeDisplay.TYPE_ID
  }

  /**
   * ############################################### PRIVATE
   */

  /**
   * _updatePosition
   *
   * @protected
   */

  protected _updatePosition(): void {

    const nodePosition = this._node.position()

    if (!this._object3D || !nodePosition) { return }

    if (!this._box) {
      this._box = new Box3().setFromObject(this._object3D)
    }

    this._object3D.position.set(nodePosition.x + 10 + this._box.max.x, nodePosition.y, nodePosition.z)
  }

  /**
   * ############################################### PUBLIC
   */

   isFocusable(): boolean {
    return false
  }
}