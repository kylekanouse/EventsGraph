import { AddressInfo } from 'net'
import { Server } from 'http'
import express from 'express'
import { afterEach, describe, expect, it } from 'vitest'
import OracleRegistry from '../../sources/OracleRegistry'
import { defineOracle } from '../../sources/inprocess/defineOracle'
import { createApiRouter } from '../http'

let server: Server | undefined

const serve = async (token: string | undefined): Promise<{ base: string, connected: () => boolean }> => {
  let connected = true
  const registry = new OracleRegistry()
  registry.register(defineOracle({
    id: 'demo',
    label: 'Demo',
    contexts: [{
      id: 'main', label: 'Main', streamable: false,
      controls: [{ control: { id: 'disconnect', label: 'Disconnect' }, run: async () => { connected = false; return 'disconnected' } }],
      open: () => () => {},
    }],
  }))
  const app = express()
  app.use(express.json())
  app.use('/api', createApiRouter(registry, token))
  server = app.listen(0)
  await new Promise((resolve) => server?.once('listening', resolve))
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`, connected: () => connected }
}

afterEach(() => { server?.close() })

describe('operator controls over HTTP', () => {

  it('are off without a configured token', async () => {
    const { base, connected } = await serve(undefined)
    const res = await fetch(`${base}/operator/controls/demo/main/disconnect`, { method: 'POST', headers: { authorization: 'Bearer anything' } })
    expect(res.status).toBe(404)
    expect(connected()).toBe(true)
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
