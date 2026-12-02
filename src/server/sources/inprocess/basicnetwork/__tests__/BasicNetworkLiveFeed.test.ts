import { describe, it, expect } from 'vitest'
import BasicNetworkLiveFeed, { LiveStep } from '../BasicNetworkLiveFeed'
import { ManifestSchema, Payload, PayloadSchema, fieldKeys, healthField } from '../../../../../contract'
import { buildRegistry } from '../../..'

const collect = (): { messages: Payload[], feed: BasicNetworkLiveFeed } => {
  const messages: Payload[] = []
  let seed = 3
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647
  const feed = new BasicNetworkLiveFeed((m) => messages.push(m), random, () => 0).start(0)
  return { messages, feed }
}

describe('BasicNetworkLiveFeed', () => {

  it('opens with a snapshot whose services carry status and weight', () => {
    const { messages } = collect()
    const snapshot = PayloadSchema.parse(messages[0])
    expect(snapshot.type).toBe('snapshot')
    if (snapshot.type !== 'snapshot') { return }
    expect(snapshot.graph.nodes.filter((n) => n.kind === 'service').every((n) => n.attrs?.status && n.attrs?.weight)).toBe(true)
  })

  it('sends only valid payloads', () => {
    const { messages, feed } = collect()
    for (let i = 0; i < 200; i++) { feed.step() }
    messages.forEach((m) => {
      expect(PayloadSchema.safeParse(m).success, JSON.stringify(m)).toBe(true)
    })
    expect(new Set(messages.map((m) => m.type))).toEqual(new Set(['snapshot', 'delta', 'activity']))
  })

  it('adds, updates and removes nodes, and never links to a node it has removed', () => {
    const { messages, feed } = collect()
    const steps: LiveStep[] = ['add', 'add', 'update', 'remove', 'request', 'error']
    steps.forEach((step) => feed.step(step))

    const deltas = messages.filter((m): m is Extract<Payload, { type: 'delta' }> => m.type === 'delta').map((m) => m.delta)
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

  it('gives each feed its own id and state', () => {
    const a = collect(), b = collect()
    a.feed.step('add')
    expect(a.feed.feed).not.toBe(b.feed.feed)
    expect(b.messages.map((m) => m.type)).toEqual(['snapshot'])
  })
})

describe('the basic network oracle', () => {

  const registry = buildRegistry()

  it('has a valid manifest with the live context\'s declared fields and no profile', () => {
    const manifests = registry.listManifests()
    manifests.forEach((m) => expect(ManifestSchema.safeParse(m).success).toBe(true))
    const live = manifests.find((m) => m.oracle.id === 'basicnetwork')?.contexts.find((c) => c.id === 'basicnetwork-live')
    expect(live?.streamable).toBe(true)
    expect(live && 'encoding' in live).toBe(false)
    expect(fieldKeys(live?.fields?.node)).toEqual(['status', 'weight'])
    expect(healthField(live?.fields?.node)?.health).toEqual({ ok: 'ok', degraded: 'warning', down: 'critical' })
    expect(live?.kinds?.link).toEqual([{ kind: 'calls', label: 'calls', inverseLabel: 'called by', closeness: 'close' }])
  })

  it('opens the live context with its attrs intact, and refuses a context it does not have', async () => {
    const request = (context: string) => ({ oracle: 'basicnetwork', context, params: {} })
    await expect(registry.open(request('nonexistent'), () => {})).rejects.toThrow('basicnetwork has no context nonexistent')

    const payloads: Payload[] = []
    const close = await registry.open(request('basicnetwork-live'), (p) => payloads.push(p))
    close()
    const snapshot = payloads[0]
    expect(snapshot.type).toBe('snapshot')
    expect(snapshot.type === 'snapshot' && snapshot.graph.nodes.some((n) => n.attrs?.status && n.attrs?.weight)).toBe(true)
  })
})
