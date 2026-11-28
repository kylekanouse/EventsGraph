import IEventsGraphCollectionContext from '../../../domain/IEventsGraphCollectionContext'
import IEventsGraphCollection from '../../../domain/IEventsGraphCollection'
import { CloseFeed, FeedSend } from '../../../domain/IFeedContext'
import { CONTRACT_VERSION, ContextRequest, Manifest } from '../../../../contract'

/**
 * Oracle
 *
 * @description An in-process oracle: an id, a label and the contexts it offers
 */

export default abstract class Oracle implements IEventsGraphCollection {

  private _contexts: IEventsGraphCollectionContext[]

  private _id: string

  private _label: string

  constructor(id: string, contexts: IEventsGraphCollectionContext[], label?: string) {
    this._id        = id
    this._label     = label || id
    this._contexts  = contexts
  }

  public getID(): string { return this._id }

  public getContexts(): IEventsGraphCollectionContext[] { return this._contexts }

  public getContextIDs(): string[] { return this._contexts.map((context) => context.getID()) }

  public findContextByID(id: string): IEventsGraphCollectionContext | undefined {
    return this._contexts.find((context) => context.getID() === id)
  }

  public getManifest(): Manifest {
    return {
      contractVersion: CONTRACT_VERSION,
      oracle: { id: this._id, label: this._label },
      contexts: this._contexts.map((context) => context.describe()),
    }
  }

  public openFeed(request: ContextRequest, send: FeedSend): CloseFeed {
    const context = this.findContextByID(request.context.toLowerCase())
    if (!context) { throw new Error(`Unable to find context "${request.context}" in ${this._id}`) }
    return context.openFeed(request, send)
  }
}
