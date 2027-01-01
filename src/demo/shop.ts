import type { SourceManifest } from '../contract'
import type { OracleAdapter, PayloadSink } from '../server/sources/OracleAdapter'
import { Fleet } from '../../examples/shop-operations/system/fleet.mjs'
import { Incidents } from '../../examples/shop-operations/system/incidents.mjs'
import { SERVICES } from '../../examples/shop-operations/system/services.mjs'
import { manifest, toCause, toDetails, toMessages, toRestartAnswer, toSnapshot } from '../../examples/shop-operations/oracle/translate.mjs'

const TICK_MS: number = 100
const CALLS_MS: number = 500

export interface ShopTimes {
  startMs?: number
  firstMs?: number
  nextMs?: number
}

/**
 * shop
 *
 * @description The shop operations example with no network in between: the same system and the same translation, in
 *              one source. Each page runs its own, so what one visitor restarts reaches no other.
 */

export const shop = ({ startMs, firstMs, nextMs }: ShopTimes = {}): OracleAdapter => {

  const fleet = new Fleet(SERVICES, { startMs })
  const incidents = new Incidents({ firstMs, nextMs })
  const watchers = new Map<PayloadSink, number>()
  let events = 0
  let timers: Array<ReturnType<typeof setInterval>> = []

  const publish = (list: object[]): void => list.forEach((event) => {
    const said = { id: ++events, at: new Date().toISOString(), ...event }
    watchers.forEach((revision, sink) => toMessages(said, revision).forEach((message: unknown) => sink(message)))
  })

  const tick = (): void => {
    const now = Date.now()
    publish(fleet.advance(now))
    incidents.due({ now, watched: watchers.size > 0, healthy: fleet.healthy }).forEach((name: string) => publish(fleet.crash(name, 'out of memory').events))
  }

  const start = (): void => { timers = [setInterval(tick, TICK_MS), setInterval(() => publish(fleet.observeCalls(Math.random)), CALLS_MS)] }

  const stop = (): void => {
    timers.forEach(clearInterval)
    timers = []
    // A last look with no one watching, so the next visit starts its own wait for the first failure.
    incidents.due({ now: Date.now(), watched: false, healthy: fleet.healthy })
  }

  return {
    id: manifest.oracle.id,
    manifest: () => manifest as SourceManifest,
    open: (_context, _params, sink) => {
      const services = fleet.snapshot()
      sink(toSnapshot(services, new Date().toISOString()))
      watchers.set(sink, services.revision)
      if (watchers.size === 1) { start() }
      return () => { if (watchers.delete(sink) && !watchers.size) { stop() } }
    },
    run: async (_context, { intent }, target, _params, subscriber) => {
      if (intent === 'cause') { return toCause(fleet.causes()) }
      const name = target && 'id' in target ? String(target.id) : ''
      if (!fleet.has(name)) { throw new Error(`no service ${name}`) }
      if (intent === 'describe') { return toDetails(fleet.snapshot(), name) }
      const { ok, reason, events: changes } = fleet.restart(name, subscriber?.idempotencyKey, Date.now())
      publish(changes)
      return toRestartAnswer(name, { accepted: ok, reason })
    },
  }
}
