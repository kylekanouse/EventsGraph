import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import {
  CONTRACT_VERSION, CancelIntentRequestSchema, ConfirmIntentRequestSchema, ManifestSchema, MessageSchema, OntologySchema, PayloadSchema, SOURCE_VERSIONS, SourceManifestSchema, SourceMessageSchema, validateIdentity,
} from '..'

const fixture = (name: string): unknown => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8'))

describe('contract versions', () => {

  it('speaks 9 to viewers and accepts sources declaring 2 to 9', () => {
    expect(CONTRACT_VERSION).toBe('9')
    expect([...SOURCE_VERSIONS]).toEqual(['2', '3', '4', '5', '6', '7', '8', '9'])
    ;['manifest-v2.json', 'manifest-v3.json', 'manifest-v4.json', 'manifest-v4-views.json', 'manifest-v5.json', 'manifest-v5-retain.json', 'manifest-v6-profile.json', 'manifest-v7.json', 'manifest-v8-ground.json', 'manifest-v9-write.json'].forEach((name) => expect(SourceManifestSchema.safeParse(fixture(name)).success, name).toBe(true))
  })

  it('serves no encoding profile: an older source\'s is accepted at the port and never passed on', () => {
    expect(ManifestSchema.safeParse(fixture('manifest-v7.json')).success).toBe(true)
    expect(ManifestSchema.safeParse(fixture('manifest-v6-profile.json')).success).toBe(false)
    expect(SourceManifestSchema.safeParse({ ...(fixture('manifest-v6-profile.json') as object), contractVersion: '7' }).success).toBe(false)
  })

  it('takes a version 3 delta from a source, and one carrying identity events', () => {
    expect(PayloadSchema.safeParse(fixture('payload-delta-v3.json')).success).toBe(true)
    expect(PayloadSchema.safeParse(fixture('payload-delta-v4.json')).success).toBe(true)
  })

  it('sends viewers version 9 messages only, with provenance a node field; a remote source\'s own messages may say any source version', () => {
    expect(MessageSchema.safeParse(fixture('message-v9.json')).success).toBe(true)
    expect(MessageSchema.safeParse(fixture('message-v8.json')).success).toBe(false)
    expect(MessageSchema.safeParse(fixture('message-v7.json')).success).toBe(false)
    expect(MessageSchema.safeParse(fixture('message-v6.json')).success).toBe(false)
    expect(MessageSchema.safeParse(fixture('message-v5.json')).success).toBe(false)
    expect(MessageSchema.safeParse(fixture('message-v4.json')).success).toBe(false)
    expect(MessageSchema.safeParse(fixture('message-v3.json')).success).toBe(false)
    ;['message-v3.json', 'message-v4.json', 'message-v5.json', 'message-v6.json', 'message-v7.json', 'message-v8.json', 'message-v9.json'].forEach((name) => expect(SourceMessageSchema.safeParse(fixture(name)).success, name).toBe(true))
  })

  it('takes a write with its confirm from a version 9 source, and a viewer\'s confirm or cancel of it by token alone', () => {
    const manifest = SourceManifestSchema.parse(fixture('manifest-v9-write.json'))
    expect(manifest.contexts[0].intents?.[1]).toMatchObject({ effect: 'write', confirm: expect.stringContaining('{params.note}') })
    expect(ConfirmIntentRequestSchema.safeParse(fixture('confirm-intent-v9.json')).success).toBe(true)
    expect(CancelIntentRequestSchema.safeParse(fixture('confirm-intent-v9.json')).success).toBe(true)
    expect(ConfirmIntentRequestSchema.safeParse({ token: 't', params: { note: 'changed' } }).success).toBe(false)
  })

  it('refuses an identity event of another type', () => {
    expect(PayloadSchema.safeParse({ type: 'delta', delta: {}, identity: [{ type: 'renamed', from: 'a', into: 'b' }] }).success).toBe(false)
  })
})

describe('validateIdentity', () => {

  const live = (ids: string[]) => (id: string) => ids.includes(id)

  it('lets a merged id leave with its delta while the survivor stays', () => {
    expect(validateIdentity([{ type: 'merged', from: 'b', into: 'a' }], { removeNodes: ['b'] }, live(['a', 'b']))).toBeUndefined()
    expect(validateIdentity([{ type: 'merged', from: 'b', into: 'a' }], {}, live(['a', 'b']))).toMatch(/does not remove/)
    expect(validateIdentity([{ type: 'merged', from: 'b', into: 'c' }], { removeNodes: ['b'] }, live(['a', 'b']))).toMatch(/does not exist after/)
    expect(validateIdentity([{ type: 'merged', from: 'a', into: 'a' }], { removeNodes: ['a'] }, live(['a']))).toMatch(/into itself/)
  })

  it('wants both ends of a split after the delta', () => {
    expect(validateIdentity([{ type: 'split', from: 'a', into: 'c' }], { upsertNodes: [{ id: 'c' }] }, live(['a']))).toBeUndefined()
    expect(validateIdentity([{ type: 'split', from: 'a', into: 'c' }], { removeNodes: ['a'], upsertNodes: [{ id: 'c' }] }, live(['a']))).toMatch(/split from a/)
  })
})

describe('OntologySchema', () => {

  it('takes types with one key set and properties', () => {
    expect(OntologySchema.safeParse({ version: '1.0.0-rc.1', entities: [{ type: 'A', key: ['id'], properties: [{ key: 'x', unit: 'km' }] }], relations: [{ type: 'r', from: 'A', to: 'A' }] }).success).toBe(true)
  })

  it('refuses a missing version, a type twice, a property twice, two health properties and an empty key', () => {
    const bad = [
      { entities: [] },
      { version: '1', entities: [] },
      { version: '1.0.0', entities: [{ type: 'A', key: ['id'] }, { type: 'A', key: ['id'] }] },
      { version: '1.0.0', entities: [{ type: 'A', key: ['id'], properties: [{ key: 'x' }, { key: 'x' }] }] },
      { version: '1.0.0', entities: [{ type: 'A', key: ['id'], properties: [{ key: 'x', role: 'health' }, { key: 'y', role: 'health' }] }] },
      { version: '1.0.0', entities: [{ type: 'A', key: [] }] },
    ]
    bad.forEach((ontology) => expect(OntologySchema.safeParse(ontology).success, JSON.stringify(ontology)).toBe(false))
  })
})

describe('views in the manifest', () => {

  it('refuses a view id twice, a URL for an asset, and a selection by kind', () => {
    const base = fixture('manifest-v4-views.json') as { contexts: Array<{ views: unknown[] }> }
    const withViews = (views: unknown[]) => ({ ...base, contexts: [{ ...base.contexts[0], views }] })
    const globe = base.contexts[0].views[0] as Record<string, unknown>
    expect(ManifestSchema.safeParse(withViews([globe, globe])).success).toBe(false)
    expect(ManifestSchema.safeParse(withViews([{ ...globe, foundation: [{ id: 'c', primitive: 'lines', asset: 'https://example.com/coast.json' }] }])).success).toBe(false)
    expect(ManifestSchema.safeParse(withViews([{ ...globe, layers: [{ id: 'x', label: 'X', select: { kind: 'site' } }] }])).success).toBe(false)
  })

  it('takes generated ticks, axes through the origin, planes, spokes and value pairs as optional keys of contract 8', () => {
    expect(ManifestSchema.safeParse(fixture('manifest-v8-ground.json')).success).toBe(true)
    const base = fixture('manifest-v8-ground.json') as { contexts: Array<{ views: Array<{ foundation: Array<Record<string, unknown>> }> }> }
    const withGenerate = (generate: unknown) => ({ ...base, contexts: [{ ...base.contexts[0], views: [{ ...base.contexts[0].views[0], foundation: [{ id: 'a', primitive: 'axis', generate }] }] }] })
    expect(ManifestSchema.safeParse(withGenerate({ on: ['x', 'x'] })).success).toBe(false)
    expect(ManifestSchema.safeParse(withGenerate({ ticks: { format: 'roman' } })).success).toBe(false)
    expect(ManifestSchema.safeParse(withGenerate({ ticks: { step: 0 } })).success).toBe(false)
    expect(ManifestSchema.safeParse(withGenerate({ ticks: { every: 2 } })).success).toBe(false)
    expect(ManifestSchema.safeParse(withGenerate({ plane: 'yz' })).success).toBe(false)
    expect(ManifestSchema.safeParse(withGenerate({ through: 'centre' })).success).toBe(false)
  })
})
