import { Message } from '../../contract'

export type FeedSend = (message: Message) => void

export type CloseFeed = () => void
