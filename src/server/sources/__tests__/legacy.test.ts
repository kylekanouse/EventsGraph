import { describe, it, expect } from 'vitest'
import { ActivityRuleSchema, CONTRACT_VERSION, EncodingProfile, LinkRuleSchema, NodeRuleSchema, SourceManifest, SourceManifestSchema } from '../../../contract'
import { PROFILE_CHANNELS, SUCCESSORS, upgradeManifest } from '../legacy'
import { upgradeOntology } from '../ontology'

const older = (encoding: EncodingProfile, version: SourceManifest['contractVersion'] = '6'): SourceManifest => ({
  contractVersion: version,
  oracle: { id: 'old', label: 'Old' },
  contexts: [{
    id: 'live', label: 'Live', streamable: true, params: { type: 'object', properties: {} },
    fields: { node: ['status', 'weight'] },
    kinds: { node: [{ kind: 'service', label: 'Service' }] },
    encoding,
  }],
})

describe('the legacy manifest translator', () => {

  it('knows every channel an encoding profile could set, so none is dropped unreported', () => {
    const shapes = { nodes: NodeRuleSchema.shape, links: LinkRuleSchema.shape, activities: ActivityRuleSchema.shape }
    ;(Object.keys(shapes) as Array<keyof typeof shapes>).forEach((list) => {
      expect([...PROFILE_CHANNELS[list]].sort()).toEqual(Object.keys(shapes[list]).filter((key) => key !== 'match').sort())
    })
  })

  it('turns a size rule for one kind from one field into that kind\'s magnitude, and drops and reports the rest', () => {
    const { manifest, dropped } = upgradeManifest(older({
      nodes: [
        { match: { kind: 'service' }, color: { from: 'attrs.status', map: { ok: '#3fb950' } }, size: { from: 'attrs.weight', scale: 'sqrt', domain: [1, 10], range: [3, 9] } },
        { match: { kind: 'gateway' }, color: '#58a6ff', size: 9 },
      ],
      links: [{ match: { kind: 'calls' }, distance: 40 }],
      activities: [{ match: { kind: 'error' }, pulse: { color: '#f85149' } }, { sound: { url: './assets/audio/x.ogg' } }],
    }))
    expect(manifest.contractVersion).toBe(CONTRACT_VERSION)
    expect('encoding' in manifest.contexts[0]).toBe(false)
    expect(manifest.contexts[0].kinds?.node).toEqual([{ kind: 'service', label: 'Service', magnitude: { from: 'weight', scale: 'sqrt', domain: [1, 10] } }])
    expect(dropped).toEqual([
      { context: 'live', channel: 'nodes.size', count: 1 },
      { context: 'live', channel: 'nodes.color', count: 2 },
      { context: 'live', channel: 'links.distance', count: 1 },
      { context: 'live', channel: 'activities.pulse', count: 1 },
      { context: 'live', channel: 'activities.sound', count: 1 },
    ].map((entry) => ({ ...entry, instead: SUCCESSORS[entry.channel] })))
  })

  it('says what replaces every channel a profile could set', () => {
    const channels = Object.entries(PROFILE_CHANNELS).flatMap(([list, names]) => names.map((name) => `${list}.${name}`))
    expect(channels.filter((channel) => !SUCCESSORS[channel])).toEqual([])
    expect(Object.keys(SUCCESSORS).sort()).toEqual([...channels].sort())
  })

  it('leaves a kind\'s declared measure alone, and a manifest without a profile as it was but for its version', () => {
    const declared = older({ nodes: [{ match: { kind: 'service' }, size: { from: 'attrs.weight', range: [3, 9] } }] })
    declared.contexts[0].kinds = { node: [{ kind: 'service', magnitude: { from: 'load' } }] }
    expect(upgradeManifest(declared).manifest.contexts[0].kinds?.node).toEqual([{ kind: 'service', magnitude: { from: 'load' } }])
    const plain: SourceManifest = { contractVersion: CONTRACT_VERSION, oracle: { id: 'new', label: 'New' }, contexts: [{ id: 'x', label: 'X', streamable: false, params: { type: 'object', properties: {} } }] }
    expect(upgradeManifest(plain)).toEqual({ manifest: plain, dropped: [] })
  })

  it('refuses a profile from a source that declares contract 7, and accepts one from an older source', () => {
    expect(SourceManifestSchema.safeParse(older({ nodes: [{ color: '#ffffff' }] }, '7')).success).toBe(false)
    expect(SourceManifestSchema.safeParse(older({ nodes: [{ color: '#ffffff' }] }, '6')).success).toBe(true)
  })
})

describe('an older operator ontology', () => {

  it('keeps a type\'s fixed repulsion and rest length as its layout, and names what else it dropped', () => {
    const { ontology, dropped } = upgradeOntology({
      version: '1.0.0',
      entities: [{ type: 'Hub', key: ['id'], encoding: { charge: -120, color: '#ff0000' } }],
      relations: [{ type: 'lane', encoding: { distance: 80 } }, { type: 'calls', encoding: { distance: { from: 'attrs.x', range: [1, 2] } } }],
    })
    expect(ontology).toEqual({
      version: '1.0.0',
      entities: [{ type: 'Hub', key: ['id'], layout: { charge: -120 } }],
      relations: [{ type: 'lane', layout: { distance: 80 } }, { type: 'calls' }],
    })
    expect(dropped).toEqual(['Hub.encoding.color', 'calls.encoding.distance'])
  })
})
