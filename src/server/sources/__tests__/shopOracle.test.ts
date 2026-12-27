import { afterEach, describe, expect, it } from 'vitest'
import path from 'path'
import { ActionResultSchema, PayloadSchema, RunIntentAnswer, SourceManifestSchema } from '../../../contract'
import { checkSource } from '../../check/checkSource'
import Session, { SessionEvent } from '../../session/Session'
import { SourcesConfig, readSourcesConfig } from '../config'
import { buildRegistry } from '../index'
import { Program, program, raw } from './programs'

const EXAMPLE = path.resolve(__dirname, '../../../../examples/shop-operations')
const TOKEN = 'a-token-for-this-test'
const RESTART = 'restart-service'

const service = (over: Record<string, unknown> = {}) => ({ name: 'ledger', team: 'money', build: 5, needs: [], process: 'running', condition: 'healthy', restarts: 0, ...over })

describe('the shop oracle: its translation', async () => {

  const t = await import(path.join(EXAMPLE, 'oracle/translate.mjs'))
  const at = '2026-01-01T00:00:00.000Z'

  it('declares a manifest the contract accepts', () => {
    expect(SourceManifestSchema.safeParse(t.manifest).error?.issues ?? []).toEqual([])
  })

  it('says every state in one word, a service that is not running before its condition', () => {
    const state = (over: Record<string, unknown>): string => t.toNode(service(over)).attrs.state
    expect(state({})).toBe('Healthy')
    expect(state({ condition: 'impaired' })).toBe('Impaired')
    expect(state({ process: 'crashed', condition: 'down' })).toBe('Crashed')
    expect(state({ process: 'starting', condition: 'down' })).toBe('Starting')
  })

  it('turns services and events into payloads the contract accepts', () => {
    const payloads = [
      t.toSnapshot({ services: [service(), service({ name: 'payments', needs: ['ledger'] })] }, at),
      ...t.toMessages({ type: 'ServiceCrashed', id: 1, revision: 1, at, reason: 'out of memory', service: service({ process: 'crashed', condition: 'down' }) }, 0),
      ...t.toMessages({ type: 'CallObserved', id: 2, at, from: 'payments', to: 'ledger', ms: 12, ok: false }, 0),
    ]
    expect(payloads.map(({ type }) => type)).toEqual(['snapshot', 'delta', 'activity', 'activity'])
    payloads.forEach((payload) => expect(PayloadSchema.safeParse(payload).error?.issues ?? []).toEqual([]))
    expect(payloads[0].graph.links).toEqual([{ source: 'payments', target: 'ledger', kind: 'needs' }])
  })

  it('passes over a change the snapshot already holds, and keeps the next one', () => {
    const change = (revision: number) => t.toMessages({ type: 'ConditionChanged', id: 1, revision, at, service: service() }, 4)
    expect([change(3).length, change(4).length, change(5).length]).toEqual([0, 0, 1])
  })

  it('answers in shapes the contract accepts, and names the cause', () => {
    const causes = t.toCause({ causes: [{ service: 'ledger', impaired: ['payments', 'web'] }], starting: [] })
    expect(causes.text).toBe('ledger has crashed. payments and web are impaired because of it.')
    expect(t.toCause({ causes: [], starting: [] }).text).toBe('Nothing has crashed.')
    const details = t.toDetails({ services: [service(), service({ name: 'payments', needs: ['ledger'] })] }, 'payments')
    ;[causes, details, t.toRestartAnswer('ledger', { accepted: true })].forEach((answer) => expect(ActionResultSchema.safeParse(answer).success).toBe(true))
    expect(t.toDetails({ services: [] }, 'nobody')).toBeUndefined()
  })
})

describe('the shop, through its oracle and Events Graph', () => {

  let running: Program[] = []
  let sessions: Session[] = []

  afterEach(async () => {
    sessions.forEach((session) => session.closeAll())
    await Promise.all(running.map((one) => one.stop()))
    running = []
    sessions = []
  })

  const start = async () => {
    const shop = await program(path.join(EXAMPLE, 'system/server.mjs'), ['--port', '0'], { SHOP_INCIDENTS: 'off', SHOP_START_MS: '300' })
    running.push(shop)
    const oracle = await program(path.join(EXAMPLE, 'oracle/server.mjs'), ['--port', '0'], { SHOP_URL: shop.url, SHOP_ORACLE_TOKEN: TOKEN })
    running.push(oracle)
    return { shop, oracle }
  }

  // The shipped sources file, with only the port changed.
  const connect = async (oracle: Program) => {
    const read = readSourcesConfig(path.join(EXAMPLE, 'sources.json'))
    if (!read.ok) { throw new Error(read.reason) }
    const config: SourcesConfig = { ...read.config, oracles: read.config.oracles.map((one) => ({ ...one, baseUrl: oracle.url })) as SourcesConfig['oracles'] }
    const registry = buildRegistry(config, { remote: { fetch: (input, init) => fetch(input, init), env: { SHOP_ORACLE_TOKEN: TOKEN } } })
    await registry.refreshAll()
    return registry
  }

  const watch = async (registry: Awaited<ReturnType<typeof connect>>, id: string, options = {}) => {
    const session = new Session(id, options)
    sessions.push(session)
    const events: SessionEvent[] = []
    session.on((event) => events.push(event))
    const sub = await session.open({ oracle: 'shop-operations', context: 'services', params: {} }, registry)
    if (!sub) { throw new Error('the feed did not open') }
    await expect.poll(() => sub.graph.node('ledger')).toBeDefined()
    return {
      session, events,
      attrs: (name: string) => sub.graph.node(name)?.attrs,
      state: (name: string) => sub.graph.node(name)?.attrs?.state,
      ask: (intent: string, target: object) => new Promise<RunIntentAnswer>((resolve) => { void session.runIntent({ feed: sub.feed, intent, target, params: {} } as Parameters<Session['runIntent']>[0], registry, resolve) }),
      agree: (token: string) => new Promise<RunIntentAnswer>((resolve) => { void session.confirmIntent(token, resolve) }),
    }
  }

  const crash = (shop: Program, name: string) => fetch(`${shop.url}/services/${name}/crash`, { method: 'POST' })
  const restarts = async (shop: Program, name: string): Promise<number> => {
    const { services } = await fetch(`${shop.url}/services`).then((r) => r.json()) as { services: Array<{ name: string, restarts: number }> }
    return services.find((one) => one.name === name)?.restarts ?? -1
  }
  const tokenOf = (answer: RunIntentAnswer): string => {
    if (!answer.ok || answer.result.type !== 'confirm') { throw new Error(`not a confirmation: ${JSON.stringify(answer)}`) }
    return answer.result.token
  }

  it('conforms to the source protocol, and refuses a caller without the token', async () => {
    const { oracle } = await start()
    process.env.SHOP_ORACLE_TOKEN = TOKEN
    try {
      const check = await checkSource({ baseUrl: oracle.url, tokenEnv: 'SHOP_ORACLE_TOKEN', seconds: 1 })
      expect(check).toMatchObject({ exit: 0, version: '9', contexts: [{ context: 'services', opened: true, refused: 0 }] })
      expect(check.reads.map(({ intent, outcome }) => [intent, outcome])).toEqual([['describe', 'ok'], ['cause', 'ok'], [RESTART, 'skipped']])
    } finally { delete process.env.SHOP_ORACLE_TOKEN }
    expect((await fetch(`${oracle.url}/eventsgraph/v2/manifest`)).status).toBe(401)
    expect((await fetch(`${oracle.url}/eventsgraph/v2/health`)).status).toBe(200)
  }, 15000)

  it('shows a crash and its cause, restarts only after a yes, and shows the recovery to everyone watching', async () => {
    const { shop, oracle } = await start()
    const registry = await connect(oracle)
    const ann = await watch(registry, 'ann'), ben = await watch(registry, 'ben')

    await crash(shop, 'ledger')
    for (const viewer of [ann, ben]) { await expect.poll(() => [viewer.state('ledger'), viewer.state('payments'), viewer.state('web')]).toEqual(['Crashed', 'Impaired', 'Impaired']) }
    expect(ann.attrs('ledger')).not.toHaveProperty('build')
    expect(await ann.ask('cause', { scene: true })).toMatchObject({ ok: true, result: { text: 'ledger has crashed. payments, checkout and web are impaired because of it.' } })

    const asked = await ann.ask(RESTART, { node: 'ledger' })
    expect(asked).toMatchObject({ result: { type: 'confirm', text: 'Restart ledger? It is Crashed. Calls to it fail until it has started.' } })
    expect(await restarts(shop, 'ledger')).toBe(0)
    expect(await ann.agree(tokenOf(asked))).toEqual({ ok: true, result: { type: 'message', text: 'Restart of ledger requested' } })
    for (const viewer of [ann, ben]) { await expect.poll(() => [viewer.state('ledger'), viewer.state('payments'), viewer.state('web')], { timeout: 3000 }).toEqual(['Healthy', 'Healthy', 'Healthy']) }
    expect(await restarts(shop, 'ledger')).toBe(1)
  }, 15000)

  it('changes nothing for a card declined, expired or used twice', async () => {
    const { shop, oracle } = await start()
    let now = 0
    const viewer = await watch(await connect(oracle), 'ann', { now: () => now })
    await crash(shop, 'ledger')
    await expect.poll(() => viewer.state('ledger')).toBe('Crashed')

    const declined = tokenOf(await viewer.ask(RESTART, { node: 'ledger' }))
    expect(viewer.session.cancelIntent(declined)).toBe(true)
    expect(await viewer.agree(declined)).toMatchObject({ ok: false })
    const late = tokenOf(await viewer.ask(RESTART, { node: 'ledger' }))
    now = 60001
    expect(await viewer.agree(late)).toEqual({ ok: false, reason: 'the confirmation expired; ask again' })
    expect(await restarts(shop, 'ledger')).toBe(0)

    const good = tokenOf(await viewer.ask(RESTART, { node: 'ledger' }))
    expect(await viewer.agree(good)).toMatchObject({ ok: true })
    expect(await viewer.agree(good)).toMatchObject({ ok: false })
    expect(await restarts(shop, 'ledger')).toBe(1)
  }, 15000)

  it('says why when someone else restarted the service while the card was open', async () => {
    const { shop, oracle } = await start()
    const viewer = await watch(await connect(oracle), 'ann')
    expect(await viewer.ask(RESTART, { node: 'ledger' })).toMatchObject({ ok: false })
    await crash(shop, 'ledger')
    await expect.poll(() => viewer.state('ledger')).toBe('Crashed')
    const token = tokenOf(await viewer.ask(RESTART, { node: 'ledger' }))
    await fetch(`${shop.url}/services/ledger/restart`, { method: 'POST' })
    await expect.poll(() => viewer.state('ledger'), { timeout: 3000 }).toBe('Healthy')
    expect(await viewer.agree(token)).toEqual({ ok: true, result: { type: 'message', text: 'Not restarted: ledger is already running' } })
    expect(await restarts(shop, 'ledger')).toBe(1)
  }, 15000)

  it('agrees with the shop for every viewer who joins while things are changing', async () => {
    const { shop, oracle } = await start()
    const registry = await connect(oracle)
    const joining = Array.from({ length: 6 }, (_, i) => watch(registry, `viewer-${i}`))
    for (const name of ['ledger', 'search', 'warehouse']) { await crash(shop, name) }
    const viewers = await Promise.all(joining)
    for (const viewer of viewers) {
      await expect.poll(() => ['ledger', 'search', 'warehouse', 'web'].map(viewer.state)).toEqual(['Crashed', 'Crashed', 'Crashed', 'Impaired'])
      expect(viewer.events.filter(({ type }) => type === 'PayloadRejected')).toEqual([])
    }
  }, 15000)

  it('lets no web page ask it for anything, even with no token set', async () => {
    const shop = await program(path.join(EXAMPLE, 'system/server.mjs'), ['--port', '0'], { SHOP_INCIDENTS: 'off' })
    running.push(shop)
    const oracle = await program(path.join(EXAMPLE, 'oracle/server.mjs'), ['--port', '0'], { SHOP_URL: shop.url, SHOP_ORACLE_TOKEN: '' })
    running.push(oracle)
    await crash(shop, 'ledger')
    const restart = (headers: Record<string, string>) => raw(oracle.url, 'POST', '/eventsgraph/v2/contexts/services/actions/restart-service', headers, JSON.stringify({ target: { node: 'ledger' } }))
    expect(await restart({ Origin: 'https://elsewhere.example', 'Content-Type': 'text/plain' })).toBe(403)
    expect(await restart({ Origin: 'null' })).toBe(403)
    expect(await restart({ Host: 'elsewhere.example' })).toBe(403)
    expect(await restarts(shop, 'ledger')).toBe(0)
    expect(await raw(oracle.url, 'GET', '//')).toBe(400)
    expect(await restart({})).toBe(200)
    expect(await restarts(shop, 'ledger')).toBe(1)
  }, 15000)

  it('ends its feed when the shop stops, and refuses new ones', async () => {
    const { shop, oracle } = await start()
    const headers = { authorization: `Bearer ${TOKEN}` }
    const feed = await fetch(`${oracle.url}/eventsgraph/v2/contexts/services/feed`, { headers })
    const ended = feed.text()
    await shop.stop()
    expect(await ended).toContain('event: snapshot')
    expect((await fetch(`${oracle.url}/eventsgraph/v2/contexts/services/feed`, { headers })).status).toBe(502)
    expect((await fetch(`${oracle.url}/eventsgraph/v2/health`)).status).toBe(200)
  }, 15000)
})
