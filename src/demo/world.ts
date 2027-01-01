import { FeaturedEntry } from '../contract'
import { builtinOntology } from '../server/sources/builtin'
import { catalogueOf } from '../server/sources/catalogue'
import { DEFAULT_POLICY } from '../server/sources/boundary'
import { FeaturedContexts } from '../server/sources/featured'
import { mathematics } from '../server/sources/inprocess/mathematics/mathematics'
import { numberCloud } from '../server/sources/inprocess/numbercloud/numberCloud'
import { supplyNetwork } from '../server/sources/inprocess/supplynetwork/supplyNetwork'
import OracleRegistry from '../server/sources/OracleRegistry'
import { Lessons, builtinLessons } from '../server/lessons/repository'
import SessionRegistry from '../server/session/SessionRegistry'
import { bootstrapBody, oraclesBody } from '../server/transport/bodies'
import { serveViewer } from '../server/transport/viewer'
import configuration from '../../examples/shop-operations/sources.json'
import { ShopTimes, shop } from './shop'
import { Port } from './wire'

const FEATURED: FeaturedEntry[] = [
  { oracle: 'shop-operations', context: 'services', label: 'A shop\'s services: find what failed and fix it' },
  { oracle: 'supplynetwork', context: 'supply-live', label: 'A port closes: watch a supply network react', params: { scenario: 'port-closure' } },
  { oracle: 'mathematics', context: 'times-tables', label: 'Times tables drawn on a circle' },
]

/**
 * serveDemo
 *
 * @description What the server does for one viewer, for one page: its sources behind the same registry, boundary and
 *              session, reached by messages. Every event that asks gets an answer, so the page never waits for what
 *              the demo leaves out.
 */

export const serveDemo = (port: Port, times?: ShopTimes): void => {

  const registry = new OracleRegistry({ overlays: {}, assets: catalogueOf() }, undefined, builtinOntology())
  const [{ fieldPolicy, actions }] = configuration.oracles
  registry.register(shop(times), { ...DEFAULT_POLICY, fieldPolicy, actions: { ...actions, write: [] } })
  ;[supplyNetwork(), mathematics(), numberCloud()].forEach((oracle) => registry.register(oracle))

  const featured = new FeaturedContexts(FEATURED), lessons = new Lessons(builtinLessons())
  const handlers = new Map<string, (payload: unknown, ack?: unknown) => void>()

  serveViewer({
    id: 'page',
    on: (event, handler) => { handlers.set(event, handler) },
    emit: (event, payload) => port.postMessage({ event, payload }),
    ask: () => Promise.reject(new Error('the demo takes no agents')),
  }, registry, new SessionRegistry())

  const reads: Record<string, () => Promise<unknown>> = {
    '/api/bootstrap': () => bootstrapBody(registry, featured, lessons),
    '/api/oracles': () => oraclesBody(registry),
  }
  handlers.set('read', (path, ack) => { void reads[path as string]?.().then(ack as (body: unknown) => void) })

  port.onmessage = ({ data }) => {
    if (!('event' in data)) { return }
    const { event, payload, ask } = data
    const reply = ask === undefined ? undefined : (answer: unknown): void => port.postMessage({ answer: ask, payload: answer })
    const handler = handlers.get(event)
    if (handler) { handler(payload, reply) } else { reply?.({ ok: false, reason: 'the demo leaves this out' }) }
  }
}
