import { describe, it, expect } from 'vitest'
import EventsGraphDataRepo from '../../server/lib/repos/EventsGraphDataRepo'
import { buildResponse } from '../../server/lib/Utils'
import {
  ActivitySchema, ContextResponseV1, ContextResponseV1Schema, EncodingProfileSchema, ManifestSchema, MessageSchema,
  NodeSchema, createV2Schemas, messagesFromV1,
} from '..'

const request = (collection: string, context: string, params: Record<string, unknown> = {}) =>
  ({ collection, context, isStream: false, params })

const firstStreamResponses = (count: number): Promise<ContextResponseV1[]> => new Promise((resolve, reject) => {
  const out: ContextResponseV1[] = []
  let close: (() => void) | undefined
  EventsGraphDataRepo.getDataStream({ ...request('basicnetwork', 'basicnetwork-operations'), isStream: true }, (err, data, closeStream) => {
    if (closeStream) { close = closeStream }
    if (err) { reject(err); return }
    if (data) { out.push(data as ContextResponseV1) }
    if (out.length >= count) { close?.(); resolve(out) }
  })
})

describe('v1 characterisation: today\'s responses validate', () => {

  it.each(['basic', 'request', 'singleNode'])('dummydata-basic (%s)', async (type) => {
    const response = await EventsGraphDataRepo.getData(request('dummydata', 'dummydata-basic', { type }))
    const result = ContextResponseV1Schema.safeParse(response)
    expect(result.success, JSON.stringify(!result.success && result.error.issues)).toBe(true)
  })

  it('basicnetwork-operations, one-shot', async () => {
    const response = await EventsGraphDataRepo.getData(request('basicnetwork', 'basicnetwork-operations'))
    expect(ContextResponseV1Schema.safeParse(response).success).toBe(true)
  })

  it('basicnetwork-operations, stream: the graph, then an event', async () => {
    const [graph, event] = await firstStreamResponses(2)
    expect(ContextResponseV1Schema.safeParse(graph).success).toBe(true)
    expect(ContextResponseV1Schema.safeParse(event).success).toBe(true)
    expect(event.eventData).toBeTruthy()
  }, 5000)

  it('buildResponse, including the empty strings it sends for a missing graph or event', () => {
    const response = buildResponse(request('x', 'y'))
    expect(response.graphData as unknown).toBe('')
    expect(response.contractVersion).toBe('1')
    expect(ContextResponseV1Schema.safeParse(response).success).toBe(true)
  })
})

describe('v1 → v2', () => {

  it('turns a one-shot response into a valid snapshot with only contract fields', async () => {
    const response = await EventsGraphDataRepo.getData(request('dummydata', 'dummydata-basic', { type: 'request' }))
    const messages = messagesFromV1(response as ContextResponseV1, { feed: 'f', seq: 1, graphAs: 'snapshot' })

    expect(messages).toHaveLength(1)
    const parsed = MessageSchema.parse(messages[0])
    expect(parsed.type).toBe('snapshot')
    expect(parsed.type === 'snapshot' && parsed.graph.nodes.every((n) => !('request' in n))).toBe(true)
  })

  it('turns a stream response into a delta, and its event into an activity', async () => {
    const [graph, event] = await firstStreamResponses(2)
    const delta = messagesFromV1(graph, { feed: 'f', seq: 2, graphAs: 'delta' })
    const activity = messagesFromV1(event, { feed: 'f', seq: 3, graphAs: 'delta', now: 0 })

    expect(MessageSchema.parse(delta[0]).type).toBe('delta')
    const parsed = MessageSchema.parse(activity[0])
    expect(parsed.type === 'activity' && parsed.activity.at).toBe('1970-01-01T00:00:00.000Z')
    expect(parsed.seq).toBe(3)
  }, 5000)
})

describe('v2 boundaries', () => {

  it('rejects unknown keys', () => {
    expect(NodeSchema.safeParse({ id: 'a', secret: 1 }).success).toBe(false)
  })

  it('takes an activity on a link or on a node, not both and not neither', () => {
    const base = { id: '1', at: '2026-11-28T00:00:00Z', kind: 'request' }
    expect(ActivitySchema.safeParse({ ...base, source: 'a', target: 'b' }).success).toBe(true)
    expect(ActivitySchema.safeParse({ ...base, node: 'a' }).success).toBe(true)
    expect(ActivitySchema.safeParse({ ...base, node: 'a', source: 'a', target: 'b' }).success).toBe(false)
    expect(ActivitySchema.safeParse({ ...base, source: 'a' }).success).toBe(false)
  })

  it('bounds sizes by configuration', () => {
    const { Message } = createV2Schemas({ maxNodesPerMessage: 1, maxLinksPerMessage: 1, maxIdLength: 8, maxTextLength: 8, maxAttrs: 1 })
    const snapshot = (nodes: unknown[]) => ({ contractVersion: '2', feed: 'f', seq: 1, type: 'snapshot', graph: { nodes, links: [] } })
    expect(Message.safeParse(snapshot([{ id: 'a' }])).success).toBe(true)
    expect(Message.safeParse(snapshot([{ id: 'a' }, { id: 'b' }])).success).toBe(false)
    expect(Message.safeParse(snapshot([{ id: 'a', attrs: { x: 1, y: 2 } }])).success).toBe(false)
  })

  it('requires the contract version on every message', () => {
    expect(MessageSchema.safeParse({ feed: 'f', seq: 1, type: 'complete' }).success).toBe(false)
    expect(MessageSchema.safeParse({ contractVersion: '2', feed: 'f', seq: 1, type: 'complete' }).success).toBe(true)
  })
})

describe('encoding profiles and manifests', () => {

  it('accepts the connector SA\'s example profile shape', () => {
    const result = EncodingProfileSchema.safeParse({
      nodes: [{ match: { kind: 'service' }, size: { from: 'val', scale: 'sqrt', range: [2, 12] }, color: { from: 'attrs.status', map: { ok: '#3fb950' } }, charge: { from: 'attrs.weight', range: [-30, -300] }, icon: './assets/icons/service.png' }],
      links: [{ match: { kind: 'calls' }, distance: 40, width: { from: 'val', range: [0.5, 3] } }],
      activities: [{ match: { kind: 'error' }, pulse: { color: '#f85149', scale: 1.6, decayMs: 800 }, sound: { url: './assets/audio/alert.ogg' } }],
    })
    expect(result.success).toBe(true)
  })

  it('keeps profile URLs on this app\'s own paths', () => {
    expect(EncodingProfileSchema.safeParse({ activities: [{ sound: { url: 'https://elsewhere.example/a.ogg' } }] }).success).toBe(false)
    expect(EncodingProfileSchema.safeParse({ nodes: [{ icon: '//elsewhere.example/a.png' }] }).success).toBe(false)
  })

  it('validates a manifest', () => {
    expect(ManifestSchema.safeParse({
      contractVersion: '2',
      oracle: { id: 'o', label: 'O' },
      contexts: [{ id: 'c', label: 'C', streamable: true, contractVersion: '2' }],
    }).success).toBe(true)
  })
})
