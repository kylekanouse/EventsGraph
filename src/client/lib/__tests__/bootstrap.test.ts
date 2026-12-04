import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetStartup } from '../bootstrap'
import { fetchFeatured } from '../featured'
import { fetchLessons } from '../lessons'
import { fetchOracles, startupOracles } from '../manifests'

afterEach(() => { vi.unstubAllGlobals(); forgetStartup() })

describe('the page\'s start-up read', () => {

  it('reads the oracles, featured contexts and lessons in one request, and a later re-read goes to the oracles', async () => {
    const fetch = vi.fn(async (url: string) => new Response(JSON.stringify({ contractVersion: '9', oracles: [], featured: [{ oracle: 'o', context: 'c' }], lessons: [], from: url })))
    vi.stubGlobal('fetch', fetch)
    const [oracles, featured, lessons] = await Promise.all([startupOracles(), fetchFeatured(), fetchLessons()])
    expect(oracles.manifests).toEqual([])
    expect(featured).toEqual([{ oracle: 'o', context: 'c' }])
    expect(lessons).toEqual([])
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/bootstrap'])
    await fetchOracles()
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/bootstrap', '/api/oracles'])
  })

  it('refuses a server on another contract at start-up too', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ contractVersion: '7', oracles: [] }))))
    await expect(startupOracles()).rejects.toThrow(/speaks contract 7/)
  })
})
