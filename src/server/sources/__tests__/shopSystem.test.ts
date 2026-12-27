import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { readFileSync, readdirSync } from 'fs'
import http from 'http'
import path from 'path'
import { Program, program, raw } from './programs'

const SYSTEM = path.resolve(__dirname, '../../../../examples/shop-operations/system')

type Service = { name: string, process: string, condition: string, restarts: number }
type Event = { type: string, revision: number, service: Service, ok?: boolean }

const NEEDS = { web: ['checkout'], checkout: ['payments', 'stock'], payments: ['ledger'], stock: [], ledger: [] }

const services = (needs: Record<string, string[]> = NEEDS) => Object.entries(needs).map(([name, list]) => ({ name, team: 't', build: 1, needs: list }))

describe('the shop system: its fleet', async () => {

  const { Fleet } = await import(path.join(SYSTEM, 'fleet.mjs'))
  const fleet = () => new Fleet(services(), { startMs: 1000 })
  const conditions = (of: { snapshot(): { services: Service[] } }): Record<string, string> => Object.fromEntries(of.snapshot().services.map(({ name, condition }) => [name, condition]))
  const said = (events: Event[]): string[] => events.map(({ type, service }) => `${type} ${service.name} ${service.condition}`)

  it('refuses needs that name no service, or form a loop', () => {
    expect(() => new Fleet(services({ a: ['b'] }))).toThrow('b, which does not exist')
    expect(() => new Fleet(services({ a: ['b'], b: ['a'] }))).toThrow('loop')
  })

  it('works every condition out from the processes: down when not running, impaired when a need is not healthy', () => {
    const shop = fleet()
    expect(shop.healthy).toBe(true)
    expect(said(shop.crash('ledger', 'out of memory').events)).toEqual(['ServiceCrashed ledger down', 'ConditionChanged payments impaired', 'ConditionChanged checkout impaired', 'ConditionChanged web impaired'])
    expect(conditions(shop)).toEqual({ ledger: 'down', payments: 'impaired', stock: 'healthy', checkout: 'impaired', web: 'impaired' })
  })

  it('restarts only what has crashed, and passes through starting on the way back', () => {
    const shop = fleet()
    expect(shop.restart('ledger', 'k0', 0)).toEqual({ ok: false, reason: 'ledger is already running', events: [] })
    shop.crash('ledger', '')
    expect(said(shop.restart('ledger', 'k1', 0).events)).toEqual(['RestartRequested ledger down'])
    expect(shop.restart('ledger', 'k2', 0)).toMatchObject({ ok: false, reason: 'ledger is already starting' })
    expect(shop.crash('ledger', '')).toMatchObject({ ok: false, reason: 'ledger is not running' })
    expect(shop.advance(999)).toEqual([])
    expect(said(shop.advance(1000))).toEqual(['ServiceStarted ledger healthy', 'ConditionChanged payments healthy', 'ConditionChanged checkout healthy', 'ConditionChanged web healthy'])
    expect(shop.healthy).toBe(true)
  })

  it('leaves a service impaired when it is restarted before what it needs', () => {
    const shop = fleet()
    shop.crash('payments', '')
    shop.crash('ledger', '')
    shop.restart('payments', 'k', 0)
    expect(said(shop.advance(1000))).toEqual(['ServiceStarted payments impaired'])
    expect(conditions(shop)).toMatchObject({ payments: 'impaired', checkout: 'impaired' })
  })

  it('gives a repeated request its first answer and changes nothing, even once things have moved on', () => {
    const shop = fleet()
    expect(shop.restart('ledger', 'early', 0).ok).toBe(false)
    shop.crash('ledger', '')
    expect(shop.restart('ledger', 'early', 0)).toEqual({ ok: false, reason: 'ledger is already running', events: [] })
    expect(shop.restart('ledger', 'k', 0).ok).toBe(true)
    shop.advance(1000)
    shop.crash('ledger', '')
    expect(shop.restart('ledger', 'k', 2000)).toEqual({ ok: true, events: [] })
    expect(shop.snapshot().services.find((s: Service) => s.name === 'ledger')).toMatchObject({ process: 'crashed', restarts: 1 })
  })

  it('names the crashed services and what each impairs', () => {
    const shop = fleet()
    expect(shop.causes()).toEqual({ causes: [], starting: [] })
    shop.crash('payments', '')
    shop.crash('ledger', '')
    expect(shop.causes()).toEqual({ causes: [{ service: 'ledger', impaired: ['checkout', 'web'] }, { service: 'payments', impaired: ['checkout', 'web'] }], starting: [] })
    shop.restart('ledger', 'k', 0)
    expect(shop.causes()).toMatchObject({ causes: [{ service: 'payments' }], starting: ['ledger'] })
  })

  it('numbers every change once and in order, and observes calls without changing anything', () => {
    const shop = fleet()
    expect(shop.crash('ledger', '').events.map((event: Event) => event.revision)).toEqual([1, 2, 3, 4])
    const calls = shop.observeCalls(() => 0.1) as Array<{ to: string, ok: boolean }>
    expect(calls.find((call) => call.to === 'ledger')?.ok).toBe(false)
    expect(calls.find((call) => call.to === 'stock')?.ok).toBe(true)
    expect(shop.snapshot().revision).toBe(4)
  })
})

describe('the shop system: what breaks, and when', async () => {

  const { Incidents } = await import(path.join(SYSTEM, 'incidents.mjs'))

  it('breaks one thing soon after someone watches, two the next time, and nothing while no one does or anything is wrong', () => {
    const incidents = new Incidents({ firstMs: 5, nextMs: 45 })
    const due = (now: number, watched: boolean, healthy: boolean): string[] => incidents.due({ now, watched, healthy })
    expect(due(0, false, true)).toEqual([])
    expect(due(100, true, true)).toEqual([])
    expect(due(104, true, true)).toEqual([])
    expect(due(105, true, true)).toEqual(['ledger'])
    expect(due(106, true, false)).toEqual([])
    expect(due(500, true, false)).toEqual([])
    expect(due(600, true, true)).toEqual([])
    expect(due(644, true, true)).toEqual([])
    expect(due(645, true, true)).toEqual(['payments', 'ledger'])
    expect(due(646, true, false)).toEqual([])
    expect(due(700, true, true)).toEqual([])
    expect(due(900, false, true)).toEqual([])
    expect(due(901, true, true)).toEqual([])
    expect(due(906, true, true)).toEqual(['ledger'])
  })
})

describe('the shop system: its API', () => {

  let shop: Program

  beforeAll(async () => { shop = await program(path.join(SYSTEM, 'server.mjs'), ['--port', '0'], { SHOP_INCIDENTS: 'off', SHOP_START_MS: '50' }) })

  afterAll(() => shop.stop())

  const post = (address: string, headers: Record<string, string> = {}, body?: string) => fetch(`${shop.url}${address}`, { method: 'POST', headers, body })

  it('crashes and restarts a service, once per key, and says why it will not', async () => {
    expect((await post('/services/ledger/restart')).status).toBe(409)
    expect((await post('/services/ledger/crash')).status).toBe(200)
    expect(await (await fetch(`${shop.url}/causes`)).json()).toEqual({ causes: [{ service: 'ledger', impaired: ['payments', 'checkout', 'web'] }], starting: [] })
    const twice = await Promise.all([post('/services/ledger/restart', { 'Idempotency-Key': 'a' }), post('/services/ledger/restart', { 'Idempotency-Key': 'a' })])
    expect(twice.map((answer) => answer.status)).toEqual([202, 202])
    await expect.poll(async () => ((await (await fetch(`${shop.url}/services`)).json()) as { services: Service[] }).services.find((s) => s.name === 'ledger')).toMatchObject({ process: 'running', restarts: 1 })
  })

  it('answers only its own page and programs on this computer', async () => {
    expect((await post('/services/search/crash', { Origin: 'https://elsewhere.example' })).status).toBe(403)
    expect((await post('/services/search/crash', { Origin: 'null' })).status).toBe(403)
    const rebound = await new Promise((resolve) => { http.get(`${shop.url}/services`, { headers: { Host: 'elsewhere.example' } }, (res) => { res.resume(); resolve(res.statusCode) }) })
    expect(rebound).toBe(403)
    expect((await post('/services/search/crash', {}, 'x'.repeat(2000))).status).toBe(413)
    expect((await post('/services/nothing/crash')).status).toBe(404)
    const { services: now } = await (await fetch(`${shop.url}/services`)).json() as { services: Service[] }
    expect(now.find((s) => s.name === 'search')?.process).toBe('running')
  })

  it('goes on running after an address it cannot read and a request that breaks off', async () => {
    expect(await raw(shop.url, 'GET', '//')).toBe(400)
    await new Promise<void>((resolve) => {
      const req = http.request(`${shop.url}/services/search/crash`, { method: 'POST', headers: { 'Content-Length': '100' } })
      req.on('error', () => resolve())
      req.write('x', () => setTimeout(() => req.destroy(new Error('broken off')), 50))
    })
    expect((await fetch(`${shop.url}/services`)).status).toBe(200)
  })

  it('knows nothing of Events Graph', () => {
    readdirSync(SYSTEM).forEach((file) => expect(readFileSync(path.join(SYSTEM, file), 'utf8')).not.toMatch(/events ?graph|oracle/i))
  })
})
