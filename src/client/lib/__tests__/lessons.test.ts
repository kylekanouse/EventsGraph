import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchLessons } from '../lessons'
import { forgetStartup } from '../bootstrap'

const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))

afterEach(() => { vi.unstubAllGlobals(); forgetStartup() })

describe('fetchLessons', () => {

  it('reads the server\'s lessons, leaving out any outside the schema', async () => {
    const lesson = { id: 'a', title: 'A', context: { oracle: 'o', context: 'c' }, steps: [{ title: 'S', text: 'T' }] }
    answer(200, { lessons: [lesson, { id: 'b', title: 'B' }] })
    expect(await fetchLessons()).toEqual([lesson])
  })

  it('offers no lessons when an older server answers 404, or none answers', async () => {
    answer(404, { ok: false })
    expect(await fetchLessons()).toEqual([])
    forgetStartup()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    expect(await fetchLessons()).toEqual([])
  })
})
