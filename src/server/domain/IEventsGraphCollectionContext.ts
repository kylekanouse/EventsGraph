import { ContextRequest, ManifestContext } from "../../contract"
import { CloseFeed, FeedSend } from "./IFeedContext"

export default interface IEventsGraphCollectionContext {
  getID(): string
  isStreamable(): boolean
  describe(): ManifestContext
  openFeed(request: ContextRequest, send: FeedSend): CloseFeed
}
