import { Socket } from 'socket.io-client'
import { v4 as uuidv4 } from 'uuid'
import { ContextRequest, Manifest, Message } from '../../contract'
import { fetchManifests } from './manifests'

type GraphMessageCallback = (message: Message) => void

export interface FeedRejected {
  feed: string
  type: Message['type']
  reason: string
}

// How long to wait for the server to confirm it closed the previous streams before sending the next request anyway.
const CLOSE_ACK_TIMEOUT_MS: number = 3000

/**
 * GraphDataService
 *
 * @description Service layer that manages Socket.IO connection for graph data.
 *              Component becomes a consumer that subscribes to data updates.
 */

export default class GraphDataService {

  private _socket: Socket
  private _hasFeed: boolean = false
  private _requestId: string | undefined
  private _feed: string | undefined

  constructor(socket: Socket) {
    this._socket = socket
    this._socket.on("feedOpened", (opened: { feed: string, requestId?: string }): void => {
      if (opened.requestId !== undefined && opened.requestId === this._requestId) { this._feed = opened.feed }
    })
  }

  // Messages from a feed this viewer has moved on from are dropped.
  private _isCurrent(feed: string | undefined): boolean {
    return feed === undefined || feed === this._feed
  }

  onGraphMessage(callback: GraphMessageCallback): GraphDataService {
    this._socket.on("graphMessage", (message: Message): void => {
      if (this._isCurrent(message.feed)) { callback(message) }
    })
    return this
  }

  onFeedRejected(callback: (rejected: FeedRejected) => void): GraphDataService {
    this._socket.on("feedRejected", (rejected: FeedRejected): void => {
      if (this._isCurrent(rejected.feed)) { callback(rejected) }
    })
    return this
  }

  /**
   * requestData
   *
   * @description Send a data request through the socket; an open stream is closed first, and the request waits
   *              for the server to confirm it
   * @param request
   * @param onBeforeEmit callback invoked before emitting (e.g., to clear graph / show loader)
   */

  requestData(
    request: ContextRequest,
    onBeforeEmit: (progress: number | undefined) => void
  ): void {

    const progress: number | undefined = (request.isStream) ? 0 : undefined
    const requestId = request.requestId ?? uuidv4()

    const send = (): void => {
      this._requestId = requestId
      this._feed = undefined
      onBeforeEmit(progress)
      this._socket.emit('getGraphFeed', JSON.stringify({ ...request, requestId }))
    }

    if (this._hasFeed) {
      this._requestId = undefined
      this._feed = undefined
      let sent = false
      const sendOnce = (): void => { if (!sent) { sent = true; send() } }
      this._socket.once('streamsClosed', sendOnce)
      setTimeout(sendOnce, CLOSE_ACK_TIMEOUT_MS)
      this._socket.emit('closeStream')
    } else {
      send()
    }

    this._hasFeed = true
  }

  fetchManifests(): Promise<Manifest[]> { return fetchManifests() }

  /**
   * dispose
   *
   * @description Clean up socket listeners
   */

  dispose(): void {
    this._socket.off("graphMessage")
    this._socket.off("feedOpened")
    this._socket.off("feedRejected")
  }
}
