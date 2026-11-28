import { Object3D } from "three"
import { EntityType } from "../types/EntityType"
import Entity from "./Entity"
import Node from "./Node"
import { createImageObject3D } from "./Utils"

/**
 * CONST
 */

const ID          : EntityType      = 'NodeUrl',
      ICON_URL    : string          = './assets/images/external-link.icon.png'

/**
 * NodeUrl
 *
 * @description Main entity to be used by nodes to create clickable objects to represent external URL links
 * @class
 * @extends {Entity}
 */

export default class NodeUrl extends Entity<NodeUrl> {

  public static TYPE_ID           : EntityType              = ID

  private _parentNode             : Node

  private _url                    : string | undefined


  /**
   * @constructor
   * @param {Node} node
   */

  constructor( node: Node ) {

    // Call parent constructor
    super( 
          createImageObject3D(ICON_URL),
          node.id.toString().concat('-url'),
        )

    // Get internal reference to node object
    this._parentNode = node

    this._url = node.url

  }

  /**
   * ############################################### GETTER / SETTER
   */

  get entityTypeID(): EntityType {
    return NodeUrl.TYPE_ID
  }

  /**
   * url
   *
   * @returns {string}
   */

  get url(): string {
    return (this._url) ? this._url : ''
  }

  /**
   * ############################################### Protected
   */

    /**
   * _updatePosition
   *
   * @protected
   */

  protected _updatePosition(): void {

    const nodePosition = this._parentNode.position()

    if (!this._object3D || !nodePosition) { return }

    this._object3D.position.set(nodePosition.x, nodePosition.y + 20, nodePosition.z)
  }

  /**
   * ############################################### PUBLIC
   */

  isFocusable(): boolean {
    return false
  }

  /**
   * onDblClick
   *
   * @param {MouseEvent} event
   * @returns {NodeUrl}
   */

  onDblClick(event: MouseEvent): NodeUrl {

    if (this._url) {
      let handle = window.open(this.url, this._parentNode.id.toString())
      handle?.blur()
      window.focus()
    }

    return this
  }
}