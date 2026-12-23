import { AddressInfo } from 'net'
import { Server } from 'http'
import express from 'express'
import { afterEach, describe, expect, it } from 'vitest'
import OracleRegistry from '../../sources/OracleRegistry'
import { defineOracle } from '../../sources/inprocess/defineOracle'
import fs from 'fs'
import path from 'path'
import { createApiRouter, healthz, unknownRoute } from '../http'
import { Ontology } from '../../../contract'

let server: Server | undefined

const serve = async (token: string | undefined, ontology?: Ontology, reload?: Parameters<typeof createApiRouter>[4]): Promise<{ base: string, connected: () => boolean }> => {
  let connected = true
  const registry = new OracleRegistry(undefined, ontology)
  registry.register(defineOracle({
    id: 'demo',
    label: 'Demo',
    contexts: [{
      id: 'main', label: 'Main', streamable: false, kinds: { node: [{ kind: 'service', label: 'Service' }] },
      controls: [{ control: { id: 'disconnect', label: 'Disconnect' }, run: async () => { connected = false; return 'disconnected' } }],
      open: () => () => {},
    }],
  }))
  const app = express()
  app.use(express.json())
  app.get('/healthz', healthz(registry))
  app.use('/api', createApiRouter(registry, token, undefined, undefined, reload))
  app.get('*', unknownRoute)
  server = app.listen(0)
  await new Promise((resolve) => server?.once('listening', resolve))
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`, connected: () => connected }
}

afterEach(() => { server?.close() })

describe('the oracles listing', () => {

  it('says the contract version, and serves the effective ontology with the manifests', async () => {
    const { base } = await serve(undefined, { version: '1.2.0', entities: [{ type: 'service', key: ['id'], label: 'Microservice' }] })
    const body = await (await fetch(`${base}/oracles`)).json()
    expect(body.contractVersion).toBe('9')
    expect(body.oracles.map((m: { oracle: { id: string } }) => m.oracle.id)).toEqual(['demo'])
    expect(body.ontology).toMatchObject({ version: '1.2.0', entities: [{ type: 'service', label: 'Microservice', key: ['id'] }] })
  })
})

describe('readiness and start-up', () => {

  it('answers a probe with the contract and how many sources are read, naming none', async () => {
    const { base } = await serve(undefined)
    const body = await (await fetch(`${base.replace(/\/api$/, '')}/healthz`)).json()
    expect(body).toEqual({ ok: true, contract: '9', sources: { ready: 1, total: 1 } })
  })

  it('is mounted on the app, outside the rate-limited /api', () => {
    const index = fs.readFileSync(path.resolve(__dirname, '../../index.ts'), 'utf8')
    expect(index).toContain("app.get('/healthz', healthz(registry))")
  })

  it('gives a starting page the oracles, featured contexts and lessons in one body', async () => {
    const { base } = await serve(undefined)
    const oracles = await (await fetch(`${base}/oracles`)).json()
    const body = await (await fetch(`${base}/bootstrap`)).json()
    expect(body).toEqual({ ...oracles, featured: [], lessons: [] })
  })
})

describe('unknown paths', () => {

  it('are answered with a 404, under /api and outside it', async () => {
    const { base } = await serve(undefined)
    const status = async (url: string) => (await fetch(url, { signal: AbortSignal.timeout(2000) })).status
    expect(await status(`${base}/nowhere`)).toBe(404)
    expect(await status(`${base.replace(/\/api$/, '')}/nowhere`)).toBe(404)
  })

  it('are handled on the app after every other route', () => {
    const index = fs.readFileSync(path.resolve(__dirname, '../../index.ts'), 'utf8')
    expect(index.indexOf("app.get('*', unknownRoute)")).toBeGreaterThan(index.indexOf("app.use('/api', createApiRouter("))
  })
})

describe('operator controls over HTTP', () => {

  it('re-read every source for the operator, answering with the gaps afterwards', async () => {
    const { base } = await serve('secret')
    expect((await fetch(`${base}/operator/refresh`, { method: 'POST' })).status).toBe(401)
    const body = await (await fetch(`${base}/operator/refresh`, { method: 'POST', headers: { authorization: 'Bearer secret' } })).json()
    expect(body).toEqual({ ok: true, sources: { ready: 1, total: 1 }, gaps: [] })
  })

  it('reload the configuration for the operator, saying what changed, and refuse an invalid one', async () => {
    const changes = { added: ['b'], removed: [], replaced: [], kept: ['a'], ontology: false }
    let next: ReturnType<NonNullable<Parameters<typeof createApiRouter>[4]>> = { ok: true, changes }
    const { base } = await serve('secret', undefined, () => next)
    const post = () => fetch(`${base}/operator/reload`, { method: 'POST', headers: { authorization: 'Bearer secret' } })
    expect((await fetch(`${base}/operator/reload`, { method: 'POST' })).status).toBe(401)
    expect(await (await post()).json()).toEqual({ ok: true, changes, sources: { ready: 1, total: 1 }, gaps: [] })
    next = { ok: false, reason: 'sources.json is invalid' }
    const refused = await post()
    expect(refused.status).toBe(400)
    expect(await refused.json()).toEqual({ ok: false, reason: 'sources.json is invalid' })
  })

  it('have nothing to reload where the server was given no configuration', async () => {
    const { base } = await serve('secret')
    expect((await fetch(`${base}/operator/reload`, { method: 'POST', headers: { authorization: 'Bearer secret' } })).status).toBe(404)
  })

  it('are off without a configured token', async () => {
    const { base, connected } = await serve(undefined)
    const res = await fetch(`${base}/operator/controls/demo/main/disconnect`, { method: 'POST', headers: { authorization: 'Bearer anything' } })
    expect(res.status).toBe(404)
    expect(connected()).toBe(true)
  })

  it('list the gaps the served manifests leave viewers to guess, for the operator only', async () => {
    const { base } = await serve('secret')
    expect((await fetch(`${base}/operator/gaps`)).status).toBe(401)
    const body = await (await fetch(`${base}/operator/gaps`, { headers: { authorization: 'Bearer secret' } })).json()
    expect(body).toEqual({ gaps: [] })
  })

  it('refuse a request without the operator\'s token', async () => {
    const { base, connected } = await serve('s3cret')
    expect((await fetch(`${base}/operator/controls`)).status).toBe(401)
    expect((await fetch(`${base}/operator/controls/demo/main/disconnect`, { method: 'POST', headers: { authorization: 'Bearer wrong' } })).status).toBe(401)
    expect(connected()).toBe(true)
  })

  it('list and run controls for the operator', async () => {
    const { base, connected } = await serve('s3cret')
    const headers = { authorization: 'Bearer s3cret', 'content-type': 'application/json' }
    expect(await (await fetch(`${base}/operator/controls`, { headers })).json()).toEqual({ controls: [{ oracle: 'demo', context: 'main', controls: [{ id: 'disconnect', label: 'Disconnect' }] }] })
    const res = await fetch(`${base}/operator/controls/demo/main/disconnect`, { method: 'POST', headers, body: '{}' })
    expect(await res.json()).toEqual({ ok: true, text: 'disconnected' })
    expect(connected()).toBe(false)
    const missing = await fetch(`${base}/operator/controls/demo/main/explode`, { method: 'POST', headers, body: '{}' })
    expect(missing.status).toBe(400)
  })
})
