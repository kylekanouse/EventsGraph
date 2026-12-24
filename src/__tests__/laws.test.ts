import { describe, it, expect } from 'vitest'
import World, { Contribution } from '../compose/World'
import { createDefaultEncoding } from '../client/engine/render/defaultEncoding'
import { identityColour } from '../client/encoding/identity'
import Semantics from '../client/viewmodel/Semantics'
import type { SceneEncoding, SceneLink, SceneNode } from '../client/engine/scene/SceneRenderer'
import { identitySlotOf } from '../client/encoding/identity'
import { meaningEncoding } from '../client/encoding/meaningEncoding'
import { GRAMMAR } from '../client/viewmodel/expression/grammar'
import { buildRegistry } from '../server/sources'
import { CONTRACT_VERSION, FACETS, Manifest, NOMINAL_SLOTS, SLOT_OPERATOR, Salience, entityType, facetsOf, relationType } from '../contract'
import { curationGaps } from '../compose/gaps'
import { effectiveOntology } from '../compose/ontology'

// Rules every source, merge and drawing must keep, whatever the data. Where one fails today, the known violators are
// listed; the list may only shrink.

const shuffled = <T>(items: ReadonlyArray<T>, seed: number): T[] => {
  let state = seed
  const random = (): number => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

const SEEDS = [1, 2, 3, 4, 5, 6, 7, 8]

describe('law: order-freedom of the merge', () => {

  const contributions: Array<[string, Contribution]> = [
    ['usgs', { entities: [{ type: 'Quake', key: 'q1', props: { mag: 5.1, place: 'Coast' } }, { type: 'Station', key: 's1', props: { name: 'North' } }], relations: [{ type: 'recorded-by', from: { type: 'Quake', key: 'q1' }, to: { type: 'Station', key: 's1' } }] }],
    ['emsc', { entities: [{ type: 'Quake', key: 'q1', props: { mag: 5.4, depth: 10 } }], relations: [] }],
    ['local', { entities: [{ type: 'Quake', key: 'q1', props: { felt: true } }, { type: 'Station', key: 's1', props: { name: 'Nord' } }], relations: [] }],
    ['other', { entities: [{ type: 'Station', key: 's2', props: { name: 'South' } }], relations: [{ type: 'recorded-by', from: { type: 'Quake', key: 'q1' }, to: { type: 'Station', key: 's2' } }] }],
  ]

  // Ids are left out: the identity table keeps the oldest key through joins, which trades order-freedom for stability.
  const merged = (order: Array<[string, Contribution]>): unknown => {
    const world = new World({ precedence: ['usgs', 'emsc'], tolerance: { mag: 0.1 } })
    order.forEach(([source, contribution]) => world.set(source, contribution))
    return world.entities().map(({ type, key, props, bySource, sources, conflicts, stub }) => ({ type, key, props, bySource, sources, conflicts, stub }))
      .sort((a, b) => `${a.type}:${a.key}`.localeCompare(`${b.type}:${b.key}`))
  }

  it('gives the same merged values, attribution and disagreements whatever order the sources arrive in', () => {
    const expected = merged(contributions)
    SEEDS.forEach((seed) => { expect(merged(shuffled(contributions, seed))).toEqual(expected) })
  })
})

describe('law: order-freedom of expression', () => {

  const nodes: SceneNode[] = Array.from({ length: 24 }, (_, i) => ({ id: `n${i}`, kind: `K${i % 3}`, group: `g${i % 5}`, val: (i % 4) + 1, attrs: {} }))

  const links: SceneLink[] = Array.from({ length: 12 }, (_, i) => ({ source: `n${i}`, target: `n${i + 1}`, val: i % 4 }))

  const ENCODINGS: Array<[string, () => SceneEncoding]> = [
    ['default encoding', () => createDefaultEncoding(identityColour())],
  ]

  // Each encoding is new per run, as a scene's is; each node is drawn in the order the snapshot lists it.
  const expression = (make: () => SceneEncoding, nodeOrder: SceneNode[], linkOrder: SceneLink[]): unknown => {
    const encoding = make()
    const byNode = Object.fromEntries(nodeOrder.map((node) => [node.id, encoding.node(node)]))
    const byLink = Object.fromEntries(linkOrder.map((link) => [`${link.source}->${link.target}`, encoding.link(link)]))
    return { nodes: Object.keys(byNode).sort().map((id) => [id, byNode[id]]), links: Object.keys(byLink).sort().map((id) => [id, byLink[id]]) }
  }

  const orderFree = (make: () => SceneEncoding): boolean => {
    const expected = JSON.stringify(expression(make, nodes, links))
    return SEEDS.every((seed) => JSON.stringify(expression(make, shuffled(nodes, seed), shuffled(links, seed + 100))) === expected)
  }

  it('draws each carrier the same whatever order a snapshot lists them in', () => {
    expect(ENCODINGS.filter(([, make]) => !orderFree(make)).map(([name]) => name)).toEqual([])
  })
})

describe('law: stability of identity', () => {

  // Where Events Graph ships a source, it declares its types' slots so no two in one context look alike.
  it('gives every type, and every value a type\'s fill shows, in a built-in context its own identity slot', () => {
    const registry = buildRegistry()
    const ontology = registry.ontology()
    const shared = registry.listManifests().flatMap((manifest) => manifest.contexts.flatMap((context) => {
      const slots = (kinds: string[], declared: (kind: string) => number | undefined): string[] => {
        const by = new Map<number, string[]>()
        kinds.forEach((kind) => { const slot = identitySlotOf(kind, declared(kind)); by.set(slot, [...(by.get(slot) ?? []), kind]) })
        return [...by.values()].filter((group) => group.length > 1).map((group) => `${manifest.oracle.id}/${context.id}: ${group.join(' = ')}`)
      }
      // A type whose fill shows a property puts each declared value in the same palette as the context's types.
      const fills = (context.kinds?.node ?? []).flatMap((k) => {
        const type = entityType(ontology, k.kind), property = type?.properties?.find((p) => p.key === type.fill)
        return Object.entries(property?.slots ?? {}).map(([value, slot]) => ({ name: `${k.kind}.${type?.fill}=${value}`, slot }))
      })
      const named = (context.kinds?.node ?? []).filter((k) => entityType(ontology, k.kind)?.fill === undefined).map((k) => ({ name: k.kind, slot: identitySlotOf(k.kind, entityType(ontology, k.kind)?.identity) }))
      const by = new Map<number, string[]>()
      ;[...named, ...fills].forEach(({ name, slot }) => by.set(slot, [...(by.get(slot) ?? []), name]))
      return [
        ...[...by.values()].filter((group) => group.length > 1).map((group) => `${manifest.oracle.id}/${context.id}: ${group.join(' = ')}`),
        ...slots((context.kinds?.link ?? []).map((k) => k.kind), (kind) => relationType(ontology, kind)?.identity),
      ]
    }))
    expect(shared).toEqual([])
  })

  it('gives each source curation declares its own slot, apart from the core of every type it reports', () => {
    const ontology = buildRegistry().ontology()
    const slots = (ontology.sources ?? []).map((source) => source.identity)
    expect(slots.every((slot) => slot !== undefined)).toBe(true)
    expect(new Set(slots).size).toBe(slots.length)
    expect(slots).not.toContain(entityType(ontology, 'Quake')?.identity)
  })

  it('is a function of the name alone when nothing is declared', () => {
    expect(identitySlotOf('Anything')).toBe(identitySlotOf('Anything'))
    expect(identitySlotOf('Anything', 4)).toBe(4)
  })

  // A shared-slot gap proposes slots for the operator to declare; computing it moves no type.
  it('holds under curation gaps: other types in the context, and the gap\'s proposal, move no type\'s slot', () => {
    const names = Array.from({ length: 40 }, (_, i) => `T${i}`)
    const manifest = (kinds: string[]): Manifest => ({ contractVersion: CONTRACT_VERSION, oracle: { id: 'o', label: 'O' }, contexts: [{ id: 'c', label: 'C', streamable: true, params: { type: 'object', properties: {} }, kinds: { node: kinds.map((kind) => ({ kind })) } }] })
    const drawn = (manifests: Manifest[]): Record<string, number> => {
      const ontology = effectiveOntology(manifests)
      return Object.fromEntries(manifests[0].contexts[0].kinds?.node?.map((k) => [k.kind, identitySlotOf(k.kind, entityType(ontology, k.kind)?.identity)]) ?? [])
    }
    const [a, b] = names.flatMap((x, i) => names.slice(i + 1).map((y) => [x, y])).find(([x, y]) => identitySlotOf(x) === identitySlotOf(y)) as string[]
    const alone = drawn([manifest([a])])
    const crowded = [manifest([a, b])]
    const before = drawn(crowded)
    const ontology = effectiveOntology(crowded)
    const snapshot = JSON.stringify(ontology)
    const gaps = curationGaps(crowded, ontology)
    expect(gaps.some((gap) => gap.kind === 'shared' && gap.proposal.length > 0)).toBe(true)
    expect(JSON.stringify(ontology)).toBe(snapshot)
    expect(drawn(crowded)).toEqual(before)
    expect(before[a]).toBe(alone[a])
  })
})

describe('laws of expression from meaning', () => {

  // Two sources that differ in every name and spelling but mean the same things.
  const server = new Semantics(
    { id: 'a', label: 'A', streamable: true, params: { type: 'object', properties: {} }, kinds: { node: [{ kind: 'Server' }], activity: [{ kind: 'Crash', outcome: 'error' }, { kind: 'Ping', outcome: 'ok' }] }, fields: { node: [{ key: 'state', role: 'health', health: { up: 'ok', slow: 'warning', down: 'critical' } }, { key: 'load', role: 'magnitude', domain: [0, 100] }] } },
    { version: '1.0.0', entities: [{ type: 'Server', key: ['id'], identity: 3 }] },
  )
  const machine = new Semantics(
    { id: 'b', label: 'B', streamable: true, params: { type: 'object', properties: {} }, kinds: { node: [{ kind: 'Machine' }], activity: [{ kind: 'Fault', outcome: 'error' }, { kind: 'Heartbeat', outcome: 'ok' }] }, fields: { node: [{ key: 'status', role: 'health', health: { green: 'ok', amber: 'warning', red: 'critical' } }, { key: 'utilisation', role: 'magnitude', domain: [0, 1] }] } },
    { version: '1.0.0', entities: [{ type: 'Machine', key: ['id'], identity: 3 }] },
  )
  const context = { kind: 'Server', color: [0.2, 0.4, 0.6] as [number, number, number], size: 4, onNode: true }

  it('equivalence: the same meaning from two sources is drawn the same, whatever they call it', () => {
    const a = meaningEncoding(server), b = meaningEncoding(machine)
    expect(a.node({ id: '1', kind: 'Server', attrs: { state: 'down', load: 50 } })).toEqual(b.node({ id: '1', kind: 'Machine', attrs: { status: 'red', utilisation: 0.5 } }))
    expect(a.node({ id: '1', kind: 'Server', attrs: { state: 'up', load: 100 } })).toEqual(b.node({ id: '1', kind: 'Machine', attrs: { status: 'green', utilisation: 1 } }))
    expect(a.activity({ id: 'x', kind: 'Crash', node: '1' }, context)).toEqual(b.activity({ id: 'x', kind: 'Fault', node: '1' }, context))
    expect(a.activity({ id: 'x', kind: 'Ping', node: '1' }, context)).toEqual(b.activity({ id: 'x', kind: 'Heartbeat', node: '1' }, context))
  })

  it('expressiveness: meanings users must tell apart are drawn apart, and only they', () => {
    const encoding = meaningEncoding(server)
    const states = ['up', 'slow', 'down'].map((state) => JSON.stringify(encoding.node({ id: '1', kind: 'Server', attrs: { state, load: 50 } })))
    expect(new Set(states).size).toBe(3)
    const outcomes = (['ok', 'warning', 'error'] as const).map((outcome) => JSON.stringify(encoding.activity({ id: 'x', kind: 'Ping', outcome, node: '1' }, context)))
    expect(new Set(outcomes).size).toBe(3)
    expect(encoding.node({ id: '1', kind: 'Server', attrs: { state: 'up', load: 50 } })).toEqual(encoding.node({ id: '2', kind: 'Server', attrs: { state: 'up', load: 50, note: 'other' } }))
  })

  it('markedness: the normal value of each scale draws no cue', () => {
    expect(GRAMMAR.filter((row) => ['health.ok', 'outcome.ok', 'salience.routine'].includes(row.meaning)).map((row) => row.cues)).toEqual([[], [], []])
    const encoding = meaningEncoding(server)
    const healthy = encoding.node({ id: '1', kind: 'Server', attrs: { state: 'up' } })
    expect([healthy.outline, healthy.emphasis]).toEqual([undefined, undefined])
    expect(encoding.activity({ id: 'x', kind: 'Ping', node: '1' }, context)).toMatchObject({ color: context.color })
    expect(encoding.activity({ id: 'x', kind: 'Ping', node: '1' }, context).shape).toBeUndefined()
  })

  // Inactive needs a decision on its second cue.
  const NOT_YET_REDUNDANT = ['health.inactive']

  it('redundancy: every departure from normal has at least two cues in different dimensions, and a name', () => {
    const departures = GRAMMAR.filter((row) => ['health.', 'outcome.', 'salience.', 'direction.'].some((scale) => row.meaning.startsWith(scale))).filter((row) => row.cues.length > 0)
    expect(departures.every((row) => row.label.length > 0)).toBe(true)
    expect(departures.filter((row) => new Set(row.cues.map((cue) => `${cue.channel}.${cue.dimension}`)).size < 2).map((row) => row.meaning)).toEqual(NOT_YET_REDUNDANT)
  })

  it('context: no meaning is read from the spelling of a kind', () => {
    const anonymous = new Semantics()
    expect(anonymous.outcomeOf({ kind: 'error' })).toBe('ok')
    expect(meaningEncoding(anonymous).activity({ id: 'x', kind: 'error', node: '1' }, context).shape).toBeUndefined()
  })
})

describe('laws of facets', () => {

  it('catalogue: prerequisites come first and are acyclic, each slot has its one operator, nominal slots never superpose', () => {
    const names = FACETS.map((entry) => entry.facet)
    expect(new Set(names).size).toBe(names.length)
    FACETS.forEach((entry, i) => (entry.after ?? []).forEach((before) => {
      expect(names.indexOf(before)).toBeGreaterThanOrEqual(0)
      expect(names.indexOf(before)).toBeLessThan(i)
    }))
    expect([...NOMINAL_SLOTS].filter((slot) => SLOT_OPERATOR[slot] === 'superposition')).toEqual([])
    expect(FACETS.filter((entry) => entry.yields && entry.yields.scale !== 'health')).toEqual([])
  })

  it('earned expression: a facet appears if and only if its ingredients are present', () => {
    const fields = [{ key: 'state', role: 'health' as const }, { key: 'load', role: 'magnitude' as const }, { key: 'lat', role: 'position' as const, coordinate: 'latitude' as const }, { key: 'lon', role: 'position' as const, coordinate: 'longitude' as const }]
    const names = (attrs: Record<string, unknown>, provenance?: Parameters<typeof facetsOf>[0]['provenance']) => facetsOf({ type: 'Server', attrs, fields, provenance }).map((entry) => entry.facet)
    expect(names({})).toEqual(['Typed', 'Healthy'])
    expect(names({ load: 3, lat: 10, lon: 20 })).toEqual(['Typed', 'Healthy', 'Measured', 'Located'])
    expect(names({ lat: 100, lon: 20 })).toEqual(['Typed', 'Healthy'])
    expect(names({}, { sources: ['a'], partial: false, disputed: ['load'], stub: false })).toEqual(['Typed', 'Healthy', 'Attributed', 'Disputed'])
    expect(names({}, { sources: [], partial: false, disputed: ['load'], stub: true })).toEqual(['Typed', 'Healthy', 'Provisional'])
  })

  it('earned expression: the band is empty at normal and marks only what departs from it', () => {
    const semantics = new Semantics(undefined, { version: '1.0.0', entities: [{ type: 'Quake', key: ['id'] }] }, 'quakes')
    const encoding = meaningEncoding(semantics)
    expect(encoding.node({ id: '1', kind: 'Quake' }).band).toBeUndefined()
    expect(encoding.node({ id: '1', kind: 'Quake', provenance: { sources: ['usgs', 'emsc'] } }).band).toBeUndefined()
    expect(encoding.node({ id: '1', kind: 'Quake', provenance: { sources: ['usgs'], partial: true } }).band?.filter(Boolean)).toHaveLength(1)
    expect(encoding.node({ id: '1', kind: 'Quake', provenance: { sources: ['usgs', 'emsc'], disputed: ['magnitude'] } }).band?.map(Boolean)).toEqual([false, false, false, true])
    expect(encoding.node({ id: '1', kind: 'Quake', provenance: { sources: [], stub: true } })).toMatchObject({ coreOutline: 'unfilled' })
    expect(encoding.node({ id: '1', kind: 'Quake' }).coreOutline).toBeUndefined()
  })

  it('containment: every pulse of a lower salience is smaller and shorter than every pulse of a higher one', () => {
    const tiers: Salience[] = ['routine', 'notable', 'major']
    const semantics = new Semantics({ id: 'c', label: 'C', streamable: true, params: { type: 'object', properties: {} }, kinds: { activity: tiers.map((salience) => ({ kind: salience, salience })) } })
    const encoding = meaningEncoding(semantics)
    const magnitudes = [0, 0.25, 0.5, 0.75, 1]
    ;[true, false].forEach((onNode) => {
      const looks = tiers.map((kind) => magnitudes.map((magnitude) => encoding.activity({ id: 'x', kind, node: '1', magnitude }, { color: [1, 1, 1], size: 4, onNode })))
      for (let t = 1; t < tiers.length; t++) {
        expect(Math.max(...looks[t - 1].map((look) => look.radius))).toBeLessThan(Math.min(...looks[t].map((look) => look.radius)))
        expect(Math.max(...looks[t - 1].map((look) => look.durationMs))).toBeLessThan(Math.min(...looks[t].map((look) => look.durationMs)))
      }
    })
  })
})
