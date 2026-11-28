import { describe, it, expect } from 'vitest'
import { ActivitySchema, ContextRequestSchema, EncodingProfileSchema, LinkSchema, ManifestSchema, MessageSchema, NodeSchema, PayloadSchema, createSchemas } from '..'

describe('contract boundaries', () => {

  it('rejects unknown keys', () => {
    expect(NodeSchema.safeParse({ id: 'a', secret: 1 }).success).toBe(false)
  })

  it('identifies a link by its endpoints only', () => {
    expect(LinkSchema.safeParse({ source: 'a', target: 'b' }).success).toBe(true)
    expect(LinkSchema.safeParse({ id: 'l1', source: 'a', target: 'b' }).success).toBe(false)
  })

  it('takes a request without a contract version', () => {
    expect(ContextRequestSchema.safeParse({ collection: 'o', context: 'c' }).success).toBe(true)
    expect(ContextRequestSchema.strict().safeParse({ collection: 'o', context: 'c', contractVersion: '2' }).success).toBe(false)
  })

  it('takes an activity on a link or on a node, not both and not neither', () => {
    const base = { id: '1', at: '2026-11-28T00:00:00Z', kind: 'request' }
    expect(ActivitySchema.safeParse({ ...base, source: 'a', target: 'b' }).success).toBe(true)
    expect(ActivitySchema.safeParse({ ...base, node: 'a' }).success).toBe(true)
    expect(ActivitySchema.safeParse({ ...base, node: 'a', source: 'a', target: 'b' }).success).toBe(false)
    expect(ActivitySchema.safeParse({ ...base, source: 'a' }).success).toBe(false)
  })

  it('bounds sizes by configuration', () => {
    const { Message } = createSchemas({ maxNodesPerMessage: 1, maxLinksPerMessage: 1, maxIdLength: 8, maxTextLength: 8, maxAttrs: 1 })
    const snapshot = (nodes: unknown[]) => ({ contractVersion: '2', feed: 'f', seq: 1, type: 'snapshot', graph: { nodes, links: [] } })
    expect(Message.safeParse(snapshot([{ id: 'a' }])).success).toBe(true)
    expect(Message.safeParse(snapshot([{ id: 'a' }, { id: 'b' }])).success).toBe(false)
    expect(Message.safeParse(snapshot([{ id: 'a', attrs: { x: 1, y: 2 } }])).success).toBe(false)
  })

  it('keeps the envelope off payloads and on messages', () => {
    expect(PayloadSchema.safeParse({ type: 'complete' }).success).toBe(true)
    expect(PayloadSchema.safeParse({ contractVersion: '2', feed: 'f', seq: 1, type: 'complete' }).success).toBe(false)
    expect(MessageSchema.safeParse({ type: 'complete' }).success).toBe(false)
  })

  it('requires the contract version on every message', () => {
    expect(MessageSchema.safeParse({ feed: 'f', seq: 1, type: 'complete' }).success).toBe(false)
    expect(MessageSchema.safeParse({ contractVersion: '2', feed: 'f', seq: 1, type: 'complete' }).success).toBe(true)
  })
})

describe('encoding profiles and manifests', () => {

  it('accepts a profile that uses every channel', () => {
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
      contexts: [{ id: 'c', label: 'C', streamable: true }],
    }).success).toBe(true)
  })

  it('rejects a manifest context that names a contract version', () => {
    expect(ManifestSchema.safeParse({
      contractVersion: '2',
      oracle: { id: 'o', label: 'O' },
      contexts: [{ id: 'c', label: 'C', streamable: true, contractVersion: '2' }],
    }).success).toBe(false)
  })
})
