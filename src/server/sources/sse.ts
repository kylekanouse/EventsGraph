export interface SseEvent {
  event: string
  id?: string
  data: string
}

// Parses a text/event-stream body as it arrives. An event larger than maxEventBytes ends the stream with an error,
// so a source cannot make the server buffer without bound.
export class SseParser {

  private _buffer: string = ''

  private _event: string = 'message'

  private _id: string | undefined

  private _data: string[] = []

  private _size: number = 0

  constructor(private _maxEventBytes: number) {}

  push(chunk: string): SseEvent[] {

    this._buffer += chunk
    const events: SseEvent[] = []

    let newline: number
    while ((newline = this._buffer.search(/\r\n|\r|\n/)) >= 0) {
      const line = this._buffer.slice(0, newline)
      const width = (this._buffer.startsWith('\r\n', newline)) ? 2 : 1
      this._buffer = this._buffer.slice(newline + width)
      const event = this._line(line)
      if (event) { events.push(event) }
    }

    if (this._buffer.length + this._size > this._maxEventBytes) {
      throw new Error(`event larger than ${this._maxEventBytes} bytes`)
    }

    return events
  }

  private _line(line: string): SseEvent | undefined {

    if (line === '') {
      if (!this._data.length) { this._event = 'message'; return undefined }
      const event: SseEvent = { event: this._event, id: this._id, data: this._data.join('\n') }
      this._event = 'message'
      this._data = []
      this._size = 0
      return event
    }

    if (line.startsWith(':')) { return undefined }

    const colon = line.indexOf(':')
    const field = (colon < 0) ? line : line.slice(0, colon)
    const value = (colon < 0) ? '' : line.slice(colon + 1).replace(/^ /, '')

    if (field === 'event') { this._event = value || 'message' }
    if (field === 'id' && !value.includes('\0')) { this._id = value }
    if (field === 'data') {
      this._data.push(value)
      this._size += value.length
      if (this._size > this._maxEventBytes) { throw new Error(`event larger than ${this._maxEventBytes} bytes`) }
    }

    return undefined
  }
}
