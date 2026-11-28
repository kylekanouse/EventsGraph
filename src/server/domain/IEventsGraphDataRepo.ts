import IEventsGraphCollection from "./IEventsGraphCollection"
import { ContextRequest } from "../../contract"
import { CloseFeed, FeedSend } from "./IFeedContext"

export default interface IEventsGraphDataRepo {
  getCollectionIDs(): string[]
  getCollectionContextIDs(collectionID: string): string[] | void
  findCollectionByID(id: string): IEventsGraphCollection | undefined
  openFeed(request: ContextRequest, send: FeedSend): CloseFeed | Promise<CloseFeed>
}
