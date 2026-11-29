import fs from 'fs'
import { compile } from '../../../compose/translate/expression'

export type Stop = () => void

// Each JSON value a transport receives, and each failure, which never stops it.
export interface Receiver {
  data(json: unknown): void
  error(err: Error): void
}

export interface Transport {
  start(receiver: Receiver): Stop
}

export type Fetch = (url: string, init: { headers: Record<string, string>, signal: AbortSignal }) => Promise<{ ok: boolean, status: number, json(): Promise<unknown> }>

const iso = (ms: number): string => new Date(ms).toISOString().replace(/\.\d{3}Z$/, '')

const text = (value: unknown): string => typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''

// An endpoint's URL now: `{since:N}` the time N seconds ago, `{value}` the value given, `{=expression}` what the
// expression reads from `scope`; each percent-encoded.
export const renderUrl = (template: string, now: number, value?: string, scope?: unknown): string => template
  .replace(/\{since:(\d+)\}/g, (_m, seconds: string) => encodeURIComponent(iso(now - Number(seconds) * 1000)))
  .replace(/\{value\}/g, encodeURIComponent(value ?? ''))
  .replace(/\{=([^{}]+)\}/g, (_m, expression: string) => encodeURIComponent(text(compile(expression)(scope))))

export const fetchJson = async (fetch: Fetch, url: string, timeoutMs: number): Promise<unknown> => {
  const response = await fetch(url, { headers: { 'User-Agent': 'events-graph', Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) { throw Object.assign(new Error(`${new URL(url).host} answered ${response.status}`), { status: response.status }) }
  return response.json()
}

/**
 * httpJson
 *
 * @description Polls an endpoint: at once, then every interval. Each answer is one JSON value.
 */

export const httpJson = (template: string, intervalSec: number, timeoutMs: number, fetch: Fetch, now: () => number = Date.now): Transport => ({
  start: (receiver) => {
    let stopped = false
    const poll = async (): Promise<void> => {
      try {
        const json = await fetchJson(fetch, renderUrl(template, now()), timeoutMs)
        if (!stopped) { receiver.data(json) }
      } catch (err) {
        if (!stopped) { receiver.error(err as Error) }
      }
    }
    void poll()
    const timer = setInterval(() => { void poll() }, intervalSec * 1000)
    return () => { stopped = true; clearInterval(timer) }
  },
})

export interface SocketLike {
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: (() => void) | null
  onerror: ((event: unknown) => void) | null
  close(): void
}

export type OpenSocket = (url: string) => SocketLike

const MAX_BACKOFF_MS: number = 30000

/**
 * wsJson
 *
 * @description A websocket that pushes JSON messages, reconnected with growing pauses when it closes. A snapshot
 *              endpoint, if given, is read first and on every reconnect, so what was missed is caught up.
 */

export const wsJson = (template: string, open: OpenSocket, snapshot?: () => Promise<unknown>, now: () => number = Date.now): Transport => ({
  start: (receiver) => {
    let stopped = false, socket: SocketLike | undefined, backoff = 1000, timer: ReturnType<typeof setTimeout> | undefined
    const connect = (): void => {
      if (stopped) { return }
      if (snapshot) { snapshot().then((json) => { if (!stopped) { receiver.data(json) } }, (err) => receiver.error(err as Error)) }
      try { socket = open(renderUrl(template, now())) } catch (err) { receiver.error(err as Error); retry(); return }
      socket.onmessage = (event) => {
        backoff = 1000
        try { receiver.data(JSON.parse(typeof event.data === 'string' ? event.data : String(event.data))) } catch (err) { receiver.error(err as Error) }
      }
      socket.onerror = () => receiver.error(new Error('websocket error'))
      socket.onclose = () => retry()
    }
    const retry = (): void => {
      if (stopped) { return }
      timer = setTimeout(connect, backoff)
      backoff = Math.min(MAX_BACKOFF_MS, backoff * 2)
    }
    connect()
    return () => { stopped = true; clearTimeout(timer); if (socket) { socket.onclose = null; socket.close() } }
  },
})

export interface FileSystem {
  stat(path: string): Promise<{ size: number }>
  read(path: string, start: number, end: number): Promise<string>
}

export const nodeFileSystem: FileSystem = {
  stat: (path) => fs.promises.stat(path),
  read: async (path, start, end) => {
    const handle = await fs.promises.open(path, 'r')
    try {
      const buffer = Buffer.alloc(end - start)
      await handle.read(buffer, 0, end - start, start)
      return buffer.toString('utf8')
    } finally {
      await handle.close()
    }
  },
}

/**
 * jsonLines
 *
 * @description Reads a file one JSON value per line as it grows: from its end (only what is written from now on) or
 *              from its start. A shorter file was replaced, so it is read again from the start. A line that is not
 *              JSON is reported and skipped; a partial last line waits for its newline.
 */

export const jsonLines = (path: string, from: 'start' | 'end', intervalMs: number, files: FileSystem = nodeFileSystem): Transport => ({
  start: (receiver) => {
    let stopped = false, offset: number | undefined, partial = '', reading = false
    const step = async (): Promise<void> => {
      if (reading || stopped) { return }
      reading = true
      try {
        const { size } = await files.stat(path)
        if (offset === undefined) { offset = from === 'end' ? size : 0 }
        if (size < offset) { offset = 0; partial = '' }
        if (size > offset) {
          const text = partial + await files.read(path, offset, size)
          offset = size
          const lines = text.split('\n')
          partial = lines.pop() ?? ''
          lines.filter((line) => line.trim() !== '').forEach((line) => {
            try { receiver.data(JSON.parse(line)) } catch { receiver.error(new Error(`${path}: a line is not JSON`)) }
          })
        }
      } catch (err) {
        receiver.error(err as Error)
      } finally {
        reading = false
      }
    }
    void step()
    const timer = setInterval(() => { void step() }, intervalMs)
    return () => { stopped = true; clearInterval(timer) }
  },
})
