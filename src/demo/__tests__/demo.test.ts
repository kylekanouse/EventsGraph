import { afterEach, describe, expect, it, vi } from 'vitest'
import PortSocket from '../PortSocket'
import { serveDemo } from '../world'
import { Port } from '../wire'
import FeedClient from '../../client/feed/FeedClient'
import { Message } from '../../contract'

const started: MessageChannel[] = []

const start = () => {
  const channel = new MessageChannel()
  started.push(channel)
  serveDemo(channel.port1 as unknown as Port, { startMs: 200, firstMs: 200, nextMs: 60000 })
  const socket = new PortSocket(channel.port2 as unknown as Port)
  return { socket, feeds: new FeedClient(socket as never) }
}

afterEach(() => { started.splice(0).forEach((channel) => { channel.port1.close(); channel.port2.close() }) })

const until = (holds: () => boolean) => vi.waitFor(() => { expect(holds()).toBe(true) }, { timeout: 4000, interval: 20 })

const watch = (feeds: FeedClient) => {
  const states = new Map<string, unknown>()
  feeds.onMessage((message: Message) => {
    const nodes = message.type === 'snapshot' ? message.graph.nodes : message.type === 'delta' ? message.delta.upsertNodes ?? [] : []
    nodes.forEach((node) => states.set(String(node.id), node.attrs?.state))
  })
  return states
}

describe('the static demo', () => {

  it('breaks, names the cause, and recovers only once a person agrees to the restart', async () => {
    const { feeds } = start()
    const states = watch(feeds)
    const opened = await feeds.open({ oracle: 'shop-operations', context: 'services', params: {} })
    expect(opened.ok).toBe(true)
    const feed = (opened as { feed: string }).feed
    await until(() => states.get('ledger') === 'Crashed' && states.get('web') === 'Impaired')

    const cause = await feeds.runIntent({ feed, intent: 'cause', target: { scene: true }, params: {} } as never)
    expect(JSON.stringify(cause)).toContain('ledger has crashed')

    const asked = await feeds.runIntent({ feed, intent: 'restart-service', target: { node: 'ledger' }, params: {} } as never) as any
    expect(asked.result).toMatchObject({ type: 'confirm', text: expect.stringContaining('Restart ledger?') })
    await new Promise((resolve) => setTimeout(resolve, 400))
    expect(states.get('ledger')).toBe('Crashed')

    expect((await feeds.confirmIntent(asked.result.token)).ok).toBe(true)
    await until(() => [...states.values()].every((state) => state === 'Healthy'))
    feeds.close()
  })

  it('serves each page a shop of its own', async () => {
    const one = start(), two = start()
    const mine = watch(one.feeds), theirs = watch(two.feeds)
    await one.feeds.open({ oracle: 'shop-operations', context: 'services', params: {} })
    await until(() => mine.get('ledger') === 'Crashed')
    await two.feeds.open({ oracle: 'shop-operations', context: 'services', params: {} })
    await until(() => theirs.size === 8)
    expect(theirs.get('ledger')).toBe('Healthy')
    one.feeds.close()
    two.feeds.close()
  })

  it('leads with the shop, and offers every featured context and lesson it names', async () => {
    const body = await start().socket.emitWithAck('read', '/api/bootstrap')
    expect(body.featured.map((entry: { oracle: string }) => entry.oracle)).toEqual(['shop-operations', 'supplynetwork', 'mathematics'])
    expect(body.oracles.map((entry: any) => entry.oracle.id).sort()).toEqual(['mathematics', 'numbercloud', 'shop-operations', 'supplynetwork'])
    expect(body.lessons.length).toBeGreaterThan(0)
  })

  it('answers what it leaves out instead of leaving the page waiting', async () => {
    expect(await start().socket.emitWithAck('joinRoom', { room: 'a' })).toMatchObject({ ok: false })
  })
})
