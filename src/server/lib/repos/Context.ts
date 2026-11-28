import IEventsGraphCollectionContext from "../../domain/IEventsGraphCollectionContext"
import IEventsGraphCollectionContextRequest from "../../domain/IEventsGraphCollectionContextRequest"
import IEventsGraphCollectionContextResponse from "../../domain/IEventsGraphCollectionContextResponse"
import IUpdateGraphDataCallback from "../../domain/IUpdateGraphDataCallback"
import { isFeedContext } from "../../domain/IFeedContext"
import { EMPTY_PARAMS_SCHEMA, EncodingProfile, ManifestContext } from "../../../contract"

/**
 * Context
 * 
 * @abstract
 * @class
 * @implements {IEventsGraphCollectionContext}
 */
export abstract class Context implements IEventsGraphCollectionContext {

  protected abstract _id: string

  protected _label: string | undefined

  protected _encoding: EncodingProfile | undefined

  /**
   * getID
   *
   * @returns string
   */

  public getID(): string {
    return this._id
  }

  /**
   * isStreamable
   *
   * @type {boolean}
   */

  abstract isStreamable(): boolean

  public describe(): ManifestContext {
    const description: ManifestContext = {
      id: this._id,
      label: this._label || this._id,
      streamable: this.isStreamable(),
      contractVersion: isFeedContext(this) ? '2' : '1',
      params: EMPTY_PARAMS_SCHEMA,
    }
    if (this._encoding) { description.encoding = this._encoding }
    return description
  }

  /**
   * getData
   *
   * @param request {IEventsGraphCollectionContextRequest}
   * @returns Promise<IEventsGraphCollectionContextResponse>
   */
   
  abstract getData(request: IEventsGraphCollectionContextRequest): Promise<IEventsGraphCollectionContextResponse>

  /**
   * 
   * @param {IEventsGraphCollectionContextRequest} request 
   * @param {IUpdateGraphDataCallback} cb 
   */

  abstract getDataStream(request: IEventsGraphCollectionContextRequest, cb: IUpdateGraphDataCallback): void
}