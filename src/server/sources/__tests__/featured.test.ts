import { AddressInfo } from 'net'
import { Server } from 'http'
import express from 'express'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { FeaturedListSchema } from '../../../contract'
import { logger } from '../../platform/logger'
import { createApiRouter } from '../../transport/http'
import { buildRegistry } from '..'
import { builtinFeatured } from '../builtin'
import { SourcesConfigSchema } from '../config'
import { FeaturedContexts, featuredFor } from '../featured'

let server: Server | undefined

afterEach(() => {
  server?.close()
  vi.restoreAllMocks()
})

describe('the featured contexts', () => {

  const manifests = buildRegistry().listManifests()

  it('are Events Graph\'s own when the operator names none: a port closing first, and one maths scene last', () => {
    const served = featuredFor({}).served(manifests)
    expect(served.map((entry) => `${entry.oracle}/${entry.context}`)).toEqual(['supplynetwork/supply-live', 'quakes/live', 'basicnetwork/basicnetwork-live', 'mathematics/times-tables'])
    expect(served[0].params).toMatchObject({ scenario: 'port-closure' })
    expect(builtinFeatured()).toEqual(served)
  })

  it('are the operator\'s list instead when sources.json gives one, and none for an empty list', () => {
    const config = SourcesConfigSchema.parse({ featured: [{ oracle: 'numbercloud', context: 'integers', params: { size: 'small' } }] })
    expect(featuredFor(config).served(manifests)).toEqual([{ oracle: 'numbercloud', context: 'integers', params: { size: 'small' } }])
    expect(featuredFor(SourcesConfigSchema.parse({ featured: [] })).served(manifests)).toEqual([])
  })

  it('leave out an entry naming a context that is not served, or params its schema refuses, with one log line each', () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation((() => undefined) as never)
    const featured = new FeaturedContexts([
      { oracle: 'retired', context: 'gone' },
      { oracle: 'mathematics', context: 'times-tables', params: { n: 9999 } },
      { oracle: 'mathematics', context: 'growth-race', label: 'Race' },
    ])
    expect(featured.served(manifests)).toEqual([{ oracle: 'mathematics', context: 'growth-race', label: 'Race' }])
    featured.served(manifests)
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn.mock.calls.map(([fields]) => (fields as { reason: string }).reason)).toEqual(['no such context is served', 'n is above 500'])
  })

  it('refuse an operator list outside the schema', () => {
    expect(SourcesConfigSchema.safeParse({ featured: [{ oracle: 'a' }] }).success).toBe(false)
    expect(SourcesConfigSchema.safeParse({ featured: [{ oracle: 'a', context: 'b', extra: true }] }).success).toBe(false)
    expect(SourcesConfigSchema.safeParse({ featured: Array.from({ length: 21 }, () => ({ oracle: 'a', context: 'b' })) }).success).toBe(false)
  })

  it('are served at GET /api/featured beside the oracles', async () => {
    const app = express()
    app.use('/api', createApiRouter(buildRegistry(), undefined, featuredFor({})))
    server = app.listen(0)
    await new Promise((resolve) => server?.once('listening', resolve))
    const body = await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/featured`)).json()
    expect(FeaturedListSchema.parse(body).featured.map((entry) => entry.context)).toEqual(['supply-live', 'live', 'basicnetwork-live', 'times-tables'])
  })
})
