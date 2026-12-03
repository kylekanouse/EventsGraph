import { afterEach, describe, expect, it, vi } from 'vitest'
import { fetchFeatured } from '../featured'
import { forgetStartup } from '../bootstrap'

const answer = (status: number, body: unknown) => vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(body), { status })))

afterEach(() => { vi.unstubAllGlobals(); forgetStartup() })

describe('fetchFeatured', () => {

  it('reads the server\'s featured contexts, leaving out entries outside the schema', async () => {
    answer(200, { featured: [{ oracle: 'mathematics', context: 'times-tables', params: { n: 120 } }, { oracle: 'mathematics' }] })
    expect(await fetchFeatured()).toEqual([{ oracle: 'mathematics', context: 'times-tables', params: { n: 120 } }])
  })

  it('features nothing when an older server answers 404, or none answers', async () => {
    answer(404, { ok: false })
    expect(await fetchFeatured()).toEqual([])
    forgetStartup()
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('offline') }))
    expect(await fetchFeatured()).toEqual([])
  })
})
