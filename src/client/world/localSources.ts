export type LocalTransport =
  | { kind: 'fetch', url: string, intervalSec: number }
  | { kind: 'events', url: string }
  | { kind: 'socket', url: string }
  | { kind: 'file', name: string, text: string }

export type Stop = () => void

const MIN_INTERVAL_SEC: number = 5

// What a viewer may point this browser at: the web, never a local file path or a script.
export const allowedUrl = (url: string, kind: LocalTransport['kind']): boolean => {
  try {
    const protocol = new URL(url).protocol
    return kind === 'socket' ? protocol === 'wss:' || protocol === 'ws:' : protocol === 'https:' || protocol === 'http:'
  } catch {
    return false
  }
}

export const jsonOfFile = (text: string): unknown[] => {
  try { return [JSON.parse(text)] } catch {
    return text.split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line))
  }
}

/**
 * startLocal
 *
 * @description Reads a source from this browser: polls a URL, listens to an event stream or a websocket, or reads a
 *              dropped file once. Each JSON value goes to `data`; failures go to `error` and never stop a stream.
 *              What the browser may fetch is up to the source's CORS headers.
 */

export const startLocal = (transport: LocalTransport, data: (json: unknown) => void, error: (message: string) => void): Stop => {
  if (transport.kind === 'file') {
    try { jsonOfFile(transport.text).forEach(data) } catch { error(`${transport.name} is not JSON or JSON lines`) }
    return () => {}
  }
  if (!allowedUrl(transport.url, transport.kind)) { error(`${transport.url} is not a ${transport.kind === 'socket' ? 'ws or wss' : 'http or https'} URL`); return () => {} }
  if (transport.kind === 'fetch') {
    let stopped = false
    const poll = async (): Promise<void> => {
      try {
        const response = await fetch(transport.url, { mode: 'cors', headers: { Accept: 'application/json' } })
        if (!response.ok) { throw new Error(`${new URL(transport.url).host} answered ${response.status}`) }
        const json = await response.json()
        if (!stopped) { data(json) }
      } catch (err) {
        if (!stopped) { error((err as Error).message === 'Failed to fetch' ? `${new URL(transport.url).host} cannot be reached from this browser (it may not allow other sites, CORS)` : (err as Error).message) }
      }
    }
    void poll()
    const timer = setInterval(() => { void poll() }, Math.max(MIN_INTERVAL_SEC, transport.intervalSec) * 1000)
    return () => { stopped = true; clearInterval(timer) }
  }
  const parse = (text: unknown): void => { try { data(JSON.parse(String(text))) } catch { error('a message is not JSON') } }
  if (transport.kind === 'events') {
    const source = new EventSource(transport.url)
    source.onmessage = (event) => parse(event.data)
    source.onerror = () => error(`${new URL(transport.url).host}: the event stream failed; the browser retries`)
    return () => source.close()
  }
  const socket = new WebSocket(transport.url)
  socket.onmessage = (event) => parse(event.data)
  socket.onerror = () => error(`${new URL(transport.url).host}: the websocket failed`)
  return () => socket.close()
}
