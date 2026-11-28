import { Message } from '../../contract'
import IEventsGraphCollectionContextRequest from './IEventsGraphCollectionContextRequest'

export type FeedSend = (message: Message) => void

export type CloseFeed = () => void

// A context that speaks contract v2: it sends snapshot, delta and activity messages, and stops when closed.
export default interface IFeedContext {
  openFeed(request: IEventsGraphCollectionContextRequest, send: FeedSend): CloseFeed
}

export const isFeedContext = (context: unknown): context is IFeedContext =>
  typeof (context as Partial<IFeedContext> | undefined)?.openFeed === 'function'
