import { Socket } from 'socket.io-client'
import { ACTION_DEADLINE_MS, FeedEnded, FeedHealth, FeedRejected, Manifest, Message, OpenFeedAnswer, OpenFeedRequest, RunIntentAnswer, RunIntentRequest } from '../../contract'
import { Oracles, fetchManifests, fetchOracles, startupOracles } from '../lib/manifests'

const OPEN_TIMEOUT_MS: number = 10000

const ACTION_TIMEOUT_MS: number = ACTION_DEADLINE_MS + 5000

/**
 * FeedClient
 *
 * @description The viewer's feed over Socket.IO: one current feed at a time, whose opening closes the previous one,
 *              and any extra feeds the viewer composes beside it, each with its own handler. Messages from any other
 *              feed are dropped.
 */

export default class FeedClient {

  private _socket         : Socket

  private _current        : string | undefined

  private _opening        : number                  = 0

  private _extras         : Map<string, { message(message: Message): void, ended(ended: FeedEnded): void }> = new Map()

  constructor(socket: Socket) {
    this._socket = socket
    this._socket.on('feedMessage', (message: Message): void => { this._extras.get(message.feed)?.message(message) })
    this._socket.on('feedEnded', (ended: FeedEnded): void => {
      const extra = this._extras.get(ended.feed)
      if (!extra) { return }
      this._extras.delete(ended.feed)
      extra.ended(ended)
    })
  }

  // Opens a feed beside the current one; the server limits how many a viewer may hold.
  openExtra(request: OpenFeedRequest, handlers: { message(message: Message): void, ended(ended: FeedEnded): void }): Promise<OpenFeedAnswer> {
    return new Promise((resolve) => {
      this._socket.timeout(OPEN_TIMEOUT_MS).emit('openFeed', request, (err: Error | null, answer: OpenFeedAnswer): void => {
        if (err) { resolve({ ok: false, reason: 'the server did not answer' }); return }
        if (answer.ok) { this._extras.set(answer.feed, handlers) }
        resolve(answer)
      })
    })
  }

  closeExtra(feed: string): void {
    if (!this._extras.delete(feed)) { return }
    this._socket.emit('closeFeed', { feed })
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

  runIntent(request: RunIntentRequest): Promise<RunIntentAnswer> {
    return new Promise((resolve) => {
      this._socket.timeout(ACTION_TIMEOUT_MS).emit('runIntent', request, (err: Error | null, answer: RunIntentAnswer): void => {
        resolve(err ? { ok: false, reason: 'the server did not answer' } : answer)
      })
    })
  }

  confirmIntent(token: string): Promise<RunIntentAnswer> {
    return new Promise((resolve) => {
      this._socket.timeout(ACTION_TIMEOUT_MS).emit('confirmIntent', { token }, (err: Error | null, answer: RunIntentAnswer): void => {
        resolve(err ? { ok: false, reason: 'the server did not answer' } : answer)
      })
    })
  }

  cancelIntent(token: string): void { this._socket.emit('cancelIntent', { token }) }

  close(): void {
    if (this._current) { this._socket.emit('closeFeed', { feed: this._current }) }
    this._current = undefined
  }

  fetchManifests(): Promise<Manifest[]> { return fetchManifests() }

  fetchOracles(): Promise<Oracles> { return fetchOracles() }

  startupOracles(): Promise<Oracles> { return startupOracles() }

  dispose(): void {
    this.close()
    ;[...this._extras.keys()].forEach((feed) => this.closeExtra(feed))
    this._socket.off('feedMessage')
    this._socket.off('feedRejected')
    this._socket.off('feedEnded')
    this._socket.off('feedHealth')
  }
}
