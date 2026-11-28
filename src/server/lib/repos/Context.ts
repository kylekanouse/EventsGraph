import IEventsGraphCollectionContext from "../../domain/IEventsGraphCollectionContext"
import { CloseFeed, FeedSend } from "../../domain/IFeedContext"
import { ContextRequest, EMPTY_PARAMS_SCHEMA, EncodingProfile, ManifestContext, ParamsSchema } from "../../../contract"

/**
 * Context
 *
 * @description A named view an in-process oracle offers: its manifest entry and how to open a feed of it
 */

export abstract class Context implements IEventsGraphCollectionContext {

  protected abstract _id: string

  protected _label: string | undefined

  protected _params: ParamsSchema = EMPTY_PARAMS_SCHEMA

  protected _encoding: EncodingProfile | undefined

  public getID(): string {
    return this._id
  }

  abstract isStreamable(): boolean

  public describe(): ManifestContext {
    const description: ManifestContext = {
      id: this._id,
      label: this._label || this._id,
      streamable: this.isStreamable(),
      params: this._params,
    }
    if (this._encoding) { description.encoding = this._encoding }
    return description
  }

  abstract openFeed(request: ContextRequest, send: FeedSend): CloseFeed
}
