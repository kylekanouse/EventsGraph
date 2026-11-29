import { Socket } from 'socket.io-client'
import { FeedEnded, FeedHealth, FeedRejected, Manifest, Message, OpenFeedAnswer, OpenFeedRequest, RunActionAnswer, RunActionRequest } from '../../contract'
import { Withheld, fetchManifests, fetchOracles } from '../lib/manifests'

const OPEN_TIMEOUT_MS: number = 10000

const ACTION_TIMEOUT_MS: number = 20000

/**
 * FeedClient
 *
 * @description The viewer's feed over Socket.IO: one current feed at a time. Opening a feed closes the previous
 *              one, and messages from any feed but the current one are dropped.
 */

export default class FeedClient {

  private _socket         : Socket

  private _current        : string | undefined

  private _opening        : number                  = 0

  constructor(socket: Socket) {
    this._socket = socket
  }

  get current(): string | undefined { return this._current }

  onMessage(callback: (message: Message) => void): FeedClient {
    this._socket.on('feedMessage', (message: Message): void => { if (message.feed === this._current) { callback(message) } })
    return this
  }

  onRejected(callback: (rejected: FeedRejected) => void): FeedClient {
    this._socket.on('feedRejected', (rejected: FeedRejected): void => { if (rejected.feed === this._current) { callback(rejected) } })
    return this
  }

  onHealth(callback: (health: FeedHealth) => void): FeedClient {
    this._socket.on('feedHealth', (health: FeedHealth): void => { if (health.feed === this._current) { callback(health) } })
    return this
  }

  onEnded(callback: (ended: FeedEnded) => void): FeedClient {
    this._socket.on('feedEnded', (ended: FeedEnded): void => {
      if (ended.feed !== this._current) { return }
      this._current = undefined
      callback(ended)
    })
    return this
  }

  // The current feed is set inside the ack callback, which Socket.IO runs before it handles the next packet: the
  // server answers before the feed's first message, and an awaited continuation could run after that message.
  open(request: OpenFeedRequest): Promise<OpenFeedAnswer> {

    this.close()
    const opening = ++this._opening

    return new Promise((resolve) => {
      this._socket.timeout(OPEN_TIMEOUT_MS).emit('openFeed', request, (err: Error | null, answer: OpenFeedAnswer): void => {
        if (err) { resolve({ ok: false, reason: 'the server did not answer' }); return }
        if (opening !== this._opening) {
          if (answer.ok) { this._socket.emit('closeFeed', { feed: answer.feed }) }
          resolve({ ok: false, reason: 'a later request replaced this one' })
          return
        }
        if (answer.ok) { this._current = answer.feed }
        resolve(answer)
      })
    })
  }

  runAction(request: RunActionRequest): Promise<RunActionAnswer> {
    return new Promise((resolve) => {
      this._socket.timeout(ACTION_TIMEOUT_MS).emit('runAction', request, (err: Error | null, answer: RunActionAnswer): void => {
        resolve(err ? { ok: false, reason: 'the server did not answer' } : answer)
      })
    })
  }

  close(): void {
    if (this._current) { this._socket.emit('closeFeed', { feed: this._current }) }
    this._current = undefined
  }

  fetchManifests(): Promise<Manifest[]> { return fetchManifests() }

  fetchOracles(): Promise<{ manifests: Manifest[], withheld: Withheld }> { return fetchOracles() }

  dispose(): void {
    this.close()
    this._socket.off('feedMessage')
    this._socket.off('feedRejected')
    this._socket.off('feedEnded')
    this._socket.off('feedHealth')
  }
}
