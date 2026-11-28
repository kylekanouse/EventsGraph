import Entity from "./Entity"
import EntityOnStageObserved from "./observers/EntityOnStageObserved"
import { EntityAddedToStageMessage } from "../types/EntityAddedToStageMessage"
import IGraphEntity from "../domain/IGraphEntity"

/**
 * GraphEntity
 *
 * @description Main wrapper for an entity to add graph related concepts like graphdata to entity
 * @abstract
 * @class
 */

export default abstract class GraphEntity<T, DataObj> extends Entity<T> implements IGraphEntity<DataObj> {

  /**
   * constructor
   *
   * @param {id | undefined} id
   */

  constructor(id?: string | number) {

    super(undefined, id)

    this._isOnStage = true
  }

  /**
   * ############################################### PUBLIC
   */

  /**
   * getData
   *
   * @abstract
   * @public
   * @returns {DataObj}
   */

  abstract getData(): DataObj

  /**
   * OVERRIDES
   *
   * @description The scene renderer draws graph entities, so stage changes only notify observers
   */

  addToStage(): GraphEntity<T, DataObj> {
    return this
  }

  removeFromStage(): GraphEntity<T, DataObj> {

    if (this._isOnStage) {
      this._isOnStage = false
      EntityOnStageObserved.send({action: "removed", entity: this } as EntityAddedToStageMessage)
    }

    return this
  }
}