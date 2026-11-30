import type { ModelCapabilities, ModelEvent, ModelRequest } from '../contract/assistant'

// Lines of a streamed body, decoded as UTF-8; a partial last line waits for the rest.
export async function* lines(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<string> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const stop = (): void => { void reader.cancel().catch(() => {}) }
  signal.addEventListener('abort', stop, { once: true })
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) { break }
      buffer += decoder.decode(value, { stream: true })
      let at: number
      while ((at = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, at).replace(/\r$/, '')
        buffer = buffer.slice(at + 1)
        yield line
      }
    }
    buffer += decoder.decode()
    if (buffer) { yield buffer.replace(/\r$/, '') }
  } finally {
    signal.removeEventListener('abort', stop)
    reader.releaseLock()
  }
}

export async function* ndjson(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<unknown> {
  for await (const line of lines(body, signal)) {
    if (line.trim()) { yield JSON.parse(line) }
  }
}

export interface SseEvent {
  event?: string
  data: string
}

// Server-sent events: data lines joined until a blank line ends the event.
export async function* sse(body: ReadableStream<Uint8Array>, signal: AbortSignal): AsyncGenerator<SseEvent> {
  let data: string[] = []
  let event: string | undefined
  for await (const line of lines(body, signal)) {
    if (line === '') {
      if (data.length) { yield { ...(event ? { event } : {}), data: data.join('\n') } }
      data = []
      event = undefined
    } else if (line.startsWith('data:')) {
      data.push(line.slice(5).replace(/^ /, ''))
    } else if (line.startsWith('event:')) {
      event = line.slice(6).trim()
    }
  }
  if (data.length) { yield { ...(event ? { event } : {}), data: data.join('\n') } }
}

// A failed response's reason, from the body's error field when there is one.
export const failure = async (response: Response): Promise<string> => {
  const body = await response.text().catch(() => '')
  try {
    const parsed = JSON.parse(body) as { error?: string | { message?: string } }
    const error = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message
    if (error) { return `${response.status}: ${error}` }
  } catch { /* not JSON */ }
  return `${response.status}${body ? `: ${body.slice(0, 200)}` : ''}`
}

export type Fetch = typeof fetch

// A model behind some provider's API, spoken to in the contract's request and event shapes.
export interface ModelStream {
  readonly id: string
  capabilities(): Promise<ModelCapabilities>
  stream(request: ModelRequest, signal: AbortSignal): AsyncIterable<ModelEvent>
}
