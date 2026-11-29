import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FileSystem, httpJson, jsonLines, renderUrl } from '../transports'

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(Date.parse('2026-11-29T01:00:00Z')) })
afterEach(() => { vi.useRealTimers() })

const collect = () => {
  const data: unknown[] = [], errors: string[] = []
  return { data, errors, receiver: { data: (json: unknown) => data.push(json), error: (err: Error) => errors.push(err.message) } }
}

describe('renderUrl', () => {
  it('fills {since:N} with the time N seconds ago and {value} percent-encoded', () => {
    expect(renderUrl('https://x.example/q?start={since:86400}&id={value}', Date.parse('2026-11-29T01:00:00Z'), 'a b&c')).toBe('https://x.example/q?start=2026-11-28T01%3A00%3A00&id=a%20b%26c')
  })
})

describe('httpJson', () => {
  it('polls at once and then every interval, reporting failures without stopping', async () => {
    let n = 0
    const fetch = async () => (++n === 2 ? { ok: false, status: 503, json: async () => ({}) } : { ok: true, status: 200, json: async () => ({ n }) })
    const { data, errors, receiver } = collect()
    const stop = httpJson('https://x.example/feed', 60, 1000, fetch).start(receiver)
    await vi.advanceTimersByTimeAsync(0)
    await vi.advanceTimersByTimeAsync(120000)
    stop()
    await vi.advanceTimersByTimeAsync(120000)
    expect([data, errors]).toEqual([[{ n: 1 }, { n: 3 }], ['x.example answered 503']])
  })
})

describe('jsonLines', () => {
  it('reads what is written from now on, waits for a partial line, and starts again when the file is replaced', async () => {
    let text = '{"old":1}\n'
    const files: FileSystem = { stat: async () => ({ size: Buffer.byteLength(text) }), read: async (_p, start, end) => Buffer.from(text).subarray(start, end).toString('utf8') }
    const { data, errors, receiver } = collect()
    const stop = jsonLines('log.jsonl', 'end', 100, files).start(receiver)
    await vi.advanceTimersByTimeAsync(0)
    text += '{"a":1}\n{"b":'
    await vi.advanceTimersByTimeAsync(100)
    text += '2}\nnot json\n'
    await vi.advanceTimersByTimeAsync(100)
    text = '{"c":3}\n'
    await vi.advanceTimersByTimeAsync(100)
    stop()
    expect(data).toEqual([{ a: 1 }, { b: 2 }, { c: 3 }])
    expect(errors).toEqual(['log.jsonl: a line is not JSON'])
  })
})
