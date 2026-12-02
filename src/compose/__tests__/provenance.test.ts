import { describe, it, expect } from 'vitest'
import World from '../World'
import { provenances } from '../provenance'
import { keepAttrs } from '../translate/project'
import { applyFieldPolicy } from '../policy/fieldPolicy'
import { DEFAULT_LIMITS, provenanceField } from '../../contract'

describe('provenance', () => {

  it('says who reports each entity, partial against who reports its type, with disputes and stubs', () => {
    const world = new World({ precedence: ['usgs', 'emsc'], tolerance: { magnitude: 0.2 } })
    world.set('usgs', { entities: [{ type: 'Quake', key: 'a', props: { magnitude: 5 } }, { type: 'Quake', key: 'b', props: { magnitude: 4 } }], relations: [{ type: 'in', from: { type: 'Quake', key: 'a' }, to: { type: 'Region', key: 'R' } }] })
    world.set('emsc', { entities: [{ type: 'Quake', key: 'a', props: { magnitude: 5.6 } }], relations: [] })
    const found = provenances(world.entities())
    expect(found.get('Quake:a')).toEqual({ sources: ['usgs', 'emsc'], partial: false, disputed: ['magnitude'], stub: false })
    expect(found.get('Quake:b')).toEqual({ sources: ['usgs'], partial: true, disputed: [], stub: false })
    expect(found.get('Region:R')).toEqual({ sources: [], partial: false, disputed: [], stub: true })
  })

  it('keeps attrs within the contract\'s limit', () => {
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`k${i}`, i]))
    expect(Object.keys(keepAttrs(many))).toHaveLength(DEFAULT_LIMITS.maxAttrs)
  })

  it('passes provenance through a field policy, which is about attrs, and writes it as the node field', () => {
    const payload = applyFieldPolicy({ type: 'snapshot', graph: { nodes: [{ id: 'q', attrs: { magnitude: 5, secret: 1 }, provenance: { sources: ['usgs'] } }], links: [] } }, { node: ['magnitude'] })
    expect(payload.type === 'snapshot' && payload.graph.nodes[0]).toEqual({ id: 'q', attrs: { magnitude: 5 }, provenance: { sources: ['usgs'] } })
    expect(provenanceField({ sources: ['a', 'a'], partial: false, disputed: [], stub: false })).toEqual({ sources: ['a'] })
  })
})
