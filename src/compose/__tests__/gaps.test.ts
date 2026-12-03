import { describe, it, expect } from 'vitest'
import { IDENTITY_SLOTS, Manifest, identitySlot } from '../../contract'
import { effectiveOntology } from '../ontology'
import Semantics from '../../client/viewmodel/Semantics'
import { curationGaps, gapsOf } from '../gaps'

const manifest = (contexts: Manifest['contexts']): Manifest => ({ contractVersion: '8', oracle: { id: 'demo', label: 'Demo' }, contexts })

describe('gapsOf', () => {

  it('reports fields said by key alone, and activity kinds without an outcome', () => {
    expect(gapsOf([manifest([{
      id: 'main', label: 'Main', streamable: true, params: { type: 'object', properties: {} },
      fields: { node: ['region', { key: 'status', role: 'health', health: { up: 'ok' } }, { key: 'note' }], link: ['weight'] },
      kinds: { activity: [{ kind: 'Delivery' }, { kind: 'Failure', outcome: 'error' }] },
    }])])).toEqual([
      { kind: 'inferred', of: 'field', oracle: 'demo', context: 'main', entity: 'node', property: 'region' },
      { kind: 'inferred', of: 'field', oracle: 'demo', context: 'main', entity: 'node', property: 'note' },
      { kind: 'inferred', of: 'field', oracle: 'demo', context: 'main', entity: 'link', property: 'weight' },
      { kind: 'inferred', of: 'outcome', oracle: 'demo', context: 'main', occurrence: 'Delivery' },
    ])
  })

  it('reports nothing for a context that describes what it sends', () => {
    expect(gapsOf([manifest([{ id: 'main', label: 'Main', streamable: false, params: { type: 'object', properties: {} }, fields: { node: [{ key: 'name', label: 'Name' }] }, kinds: { activity: [{ kind: 'Ping', outcome: 'ok' }] } }])])).toEqual([])
  })
})

describe('curationGaps', () => {

  const context = (id: string, kinds: string[], node: Manifest['contexts'][number]['fields']) => ({ id, label: id, streamable: true, params: { type: 'object' as const, properties: {} }, kinds: { node: kinds.map((kind) => ({ kind })) }, fields: node })

  it('reports a required facet a type cannot earn, with the contexts whose types could supply it', () => {
    const manifests = [manifest([context('stores', ['Store'], { node: [{ key: 'name', label: 'Name' }] }), context('sites', ['Site'], { node: [{ key: 'lat', role: 'position', coordinate: 'latitude' }, { key: 'lon', role: 'position', coordinate: 'longitude' }] })])]
    const ontology = effectiveOntology(manifests, { version: '1.0.0', entities: [{ type: 'Store', key: ['id'], facets: { require: ['Located', 'Attributed'] } }] })
    expect(curationGaps(manifests, ontology)).toEqual([
      { kind: 'missing', of: 'ingredient', type: 'Store', facet: 'Located', role: 'position (latitude)', couldSupply: [{ oracle: 'demo', context: 'sites', type: 'Site' }] },
      { kind: 'missing', of: 'ingredient', type: 'Store', facet: 'Located', role: 'position (longitude)', couldSupply: [{ oracle: 'demo', context: 'sites', type: 'Site' }] },
    ])
  })

  it('reports a role several fields share where the viewer reads one, until the operator pairs it', () => {
    const manifests = [manifest([context('c', ['Hub'], { node: [{ key: 'throughput', role: 'magnitude' }, { key: 'revenue', role: 'magnitude' }, { key: 'a', role: 'identifier' }, { key: 'b', role: 'identifier' }] })])]
    expect(curationGaps(manifests, effectiveOntology(manifests))).toEqual([{ kind: 'unpaired', of: 'role', type: 'Hub', role: 'magnitude', properties: ['throughput', 'revenue'] }])
    const paired = effectiveOntology(manifests, { version: '1.0.0', entities: [{ type: 'Hub', key: ['id'], facets: { pair: { magnitude: 'revenue' } } }] })
    expect(curationGaps(manifests, paired)).toEqual([])
    const semantics = new Semantics(manifests[0].contexts[0], paired)
    expect(semantics.magnitudeFieldOf('Hub')?.key).toBe('revenue')
  })

  it('reports types one context shows in the same identity colour', () => {
    const names = Array.from({ length: 40 }, (_, i) => `T${i}`)
    const [a, b] = names.flatMap((x, i) => names.slice(i + 1).map((y) => [x, y])).find(([x, y]) => identitySlot(x, IDENTITY_SLOTS) === identitySlot(y, IDENTITY_SLOTS)) as string[]
    const manifests = [manifest([context('c', [a, b], undefined)])]
    const slot = identitySlot(a, IDENTITY_SLOTS)
    const free = Array.from({ length: IDENTITY_SLOTS }, (_, i) => i + 1).filter((s) => s !== slot)
    const [, moves] = [a, b].sort()
    expect(curationGaps(manifests, effectiveOntology(manifests))).toEqual([{ kind: 'shared', of: 'identity', oracle: 'demo', context: 'c', slot, types: [a, b], free, proposal: [{ type: moves, identity: free[0] }] }])
    const declared = effectiveOntology(manifests, { version: '1.0.0', entities: [{ type: b, key: ['id'], identity: (identitySlot(a, IDENTITY_SLOTS) % IDENTITY_SLOTS) + 1 }] })
    expect(curationGaps(manifests, declared)).toEqual([])
  })

  it('proposes moving the type whose slot nobody declared, into a slot no type elsewhere declares', () => {
    const names = Array.from({ length: 40 }, (_, i) => `T${i}`)
    const [a, b] = names.flatMap((x, i) => names.slice(i + 1).map((y) => [x, y])).find(([x, y]) => identitySlot(x, IDENTITY_SLOTS) === identitySlot(y, IDENTITY_SLOTS)) as string[]
    const slot = identitySlot(a, IDENTITY_SLOTS)
    const [first, second] = [a, b].sort()
    const elsewhere = slot === 1 ? 2 : 1
    const manifests = [manifest([context('c', [a, b], undefined), context('d', ['Other'], undefined)])]
    const ontology = effectiveOntology(manifests, { version: '1.0.0', entities: [{ type: second, key: ['id'], identity: slot }, { type: 'Other', key: ['id'], identity: elsewhere }] })
    const gap = curationGaps(manifests, ontology).find((g) => g.kind === 'shared')
    expect(gap).toMatchObject({ types: [a, b] })
    expect(gap?.kind === 'shared' && gap.free).not.toContain(elsewhere)
    expect(gap?.kind === 'shared' && gap.proposal).toEqual([{ type: first, identity: gap?.kind === 'shared' ? gap.free[0] : 0 }])
  })

  it('reports a declared slot past the palette as the slot it draws in', () => {
    const manifests = [manifest([context('c', ['Pump'], undefined)])]
    const ontology = effectiveOntology(manifests, { version: '1.0.0', entities: [{ type: 'Pump', key: ['id'], identity: IDENTITY_SLOTS + 1 }] })
    expect(curationGaps(manifests, ontology)).toEqual([{ kind: 'wrapped', of: 'identity', type: 'Pump', declared: IDENTITY_SLOTS + 1, drawn: 1 }])
  })

  it('withholds a facet the operator names, whatever its ingredients', () => {
    const ontology = { version: '1.0.0', entities: [{ type: 'Quake', key: ['id'], facets: { withhold: ['Attributed'] } }] }
    const semantics = new Semantics(undefined, ontology)
    expect(semantics.facetsOf({ kind: 'Quake', provenance: { sources: ['usgs'], partial: true } }).map((f) => f.facet)).toEqual(['Typed'])
  })
})
