import IEventsGraphCollectionContext from "./IEventsGraphCollectionContext"
import { ContextRequest, Manifest } from "../../contract"
import { CloseFeed, FeedSend } from "./IFeedContext"

export default interface IEventsGraphCollection {
  getID(): string
  getContextIDs(): string[]
  getContexts(): IEventsGraphCollectionContext[]
  findContextByID(id: string): IEventsGraphCollectionContext | undefined
  getManifest(): Manifest
  openFeed(request: ContextRequest, send: FeedSend): CloseFeed | Promise<CloseFeed>
  isAvailable?(): boolean
}
