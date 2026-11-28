import { describe, it, expect } from 'vitest'
import BasicNetworkLiveFeed, { LiveStep } from '../BasicNetworkLiveFeed'
import { ManifestSchema, Message, MessageSchema } from '../../../../../../contract'
import EventsGraphDataRepo from '../../../EventsGraphDataRepo'

const collect = (): { messages: Message[], feed: BasicNetworkLiveFeed } => {
  const messages: Message[] = []
  let seed = 3
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647
  const feed = new BasicNetworkLiveFeed((m) => messages.push(m), random, () => 0).start(0)
  return { messages, feed }
}

describe('BasicNetworkLiveFeed', () => {

  it('opens with a snapshot whose services carry status and weight', () => {
    const { messages } = collect()
    const snapshot = MessageSchema.parse(messages[0])
    expect(snapshot.type).toBe('snapshot')
    if (snapshot.type !== 'snapshot') { return }
    expect(snapshot.seq).toBe(1)
    expect(snapshot.graph.nodes.filter((n) => n.kind === 'service').every((n) => n.attrs?.status && n.attrs?.weight)).toBe(true)
  })

  it('sends only valid messages, with seq increasing by one', () => {
    const { messages, feed } = collect()
    for (let i = 0; i < 200; i++) { feed.step() }
    messages.forEach((m, i) => {
      expect(MessageSchema.safeParse(m).success, JSON.stringify(m)).toBe(true)
      expect(m.seq).toBe(i + 1)
    })
    expect(new Set(messages.map((m) => m.type))).toEqual(new Set(['snapshot', 'delta', 'activity']))
  })

  it('adds, updates and removes nodes, and never links to a node it has removed', () => {
    const { messages, feed } = collect()
    const steps: LiveStep[] = ['add', 'add', 'update', 'remove', 'request', 'error']
    steps.forEach((step) => feed.step(step))

    const deltas = messages.filter((m): m is Extract<Message, { type: 'delta' }> => m.type === 'delta').map((m) => m.delta)
    expect(deltas[0].upsertNodes?.[0].id).toBe('live.worker-1')
    expect(deltas[2].upsertNodes?.[0].attrs?.status).toBeDefined()
    expect(deltas[3].removeNodes).toEqual(['live.worker-1'])

    const live = new Set<string>()
    for (let i = 0; i < 300; i++) {
      feed.step()
    }
    messages.forEach((m) => {
      if (m.type === 'snapshot') { m.graph.nodes.forEach((n) => live.add(n.id)) }
      if (m.type === 'delta') {
        m.delta.upsertNodes?.forEach((n) => live.add(n.id))
        m.delta.removeNodes?.forEach((id) => live.delete(id))
        m.delta.upsertLinks?.forEach((l) => { expect(live.has(l.source) && live.has(l.target)).toBe(true) })
      }
      if (m.type === 'activity' && m.activity.source) {
        expect(live.has(m.activity.source) && live.has(m.activity.target as string)).toBe(true)
      }
    })
  })

  it('gives each feed its own id and seq', () => {
    const a = collect(), b = collect()
    a.feed.step('add')
    expect(a.feed.feed).not.toBe(b.feed.feed)
    expect(b.messages.map((m) => m.seq)).toEqual([1])
  })
})

describe('manifests and feeds', () => {

  it('describes every oracle with a valid manifest, with the live context\'s encoding', () => {
    const manifests = EventsGraphDataRepo.getManifests()
    manifests.forEach((m) => expect(ManifestSchema.safeParse(m).success).toBe(true))
    const live = manifests.find((m) => m.oracle.id === 'basicnetwork')?.contexts.find((c) => c.id === 'basicnetwork-live')
    expect(live?.streamable).toBe(true)
    expect(live?.encoding?.activities?.length).toBeGreaterThan(0)
  })

  it('opens a feed of the live context and refuses a context it does not have', async () => {
    const request = (context: string) => ({ collection: 'basicnetwork', context, isStream: true, params: {} })
    expect(() => EventsGraphDataRepo.openFeed(request('nonexistent'), () => {})).toThrow()

    const messages: Message[] = []
    const close = await EventsGraphDataRepo.openFeed(request('basicnetwork-live'), (m) => messages.push(m))
    close()
    expect(messages[0].type).toBe('snapshot')
  })
})
