import { Port } from './wire'

type Listener = (payload: any) => void
type Answer = (answer: any) => void
type TimedAnswer = (err: Error | null, answer?: any) => void

/**
 * PortSocket
 *
 * @description The part of a Socket.IO client the page uses, over a worker's port. An answer's callback runs before
 *              the next message is handled, which FeedClient depends on.
 */

export default class PortSocket {

  readonly connected : boolean = true

  private _port      : Port

  private _listeners : Map<string, Set<Listener>> = new Map()

  private _waiting   : Map<number, Answer>        = new Map()

  private _asked     : number                     = 0

  constructor(port: Port) {
    this._port = port
    port.onmessage = ({ data }) => {
      if ('answer' in data) {
        const answer = this._waiting.get(data.answer)
        this._waiting.delete(data.answer)
        answer?.(data.payload)
        return
      }
      ;[...this._listeners.get(data.event) ?? []].forEach((listener) => listener(data.payload))
    }
  }

  on(event: string, listener: Listener): this {
    this._listeners.set(event, (this._listeners.get(event) ?? new Set()).add(listener))
    return this
  }

  off(event: string, listener?: Listener): this {
    if (listener) { this._listeners.get(event)?.delete(listener) } else { this._listeners.delete(event) }
    return this
  }

  emit(event: string, payload?: unknown, answer?: Answer): this {
    if (!answer) { this._port.postMessage({ event, payload }); return this }
    const ask = ++this._asked
    this._waiting.set(ask, answer)
    this._port.postMessage({ event, payload, ask })
    return this
  }

  emitWithAck(event: string, payload?: unknown): Promise<any> { return new Promise((resolve) => { this.emit(event, payload, resolve) }) }

  timeout(ms: number): { emit(event: string, payload: unknown, answer: TimedAnswer): void } {
    return {
      emit: (event, payload, answer) => {
        let late = false
        const timer = setTimeout(() => { late = true; answer(new Error('operation has timed out')) }, ms)
        this.emit(event, payload, (value) => {
          if (late) { return }
          clearTimeout(timer)
          answer(null, value)
        })
      },
    }
  }
}
