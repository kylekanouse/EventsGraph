import { describe, expect, it } from 'vitest'
import { Resolver, ServiceResolver } from '../../../contract'
import World from '../../World'
import { ExpressionError, HELPER_NAMES, compile } from '../expression'
import { Windower, compileProjection } from '../project'
import { rekeyer, resolve, toAsk } from '../resolve'
import { compileTranslation } from '../translate'

describe('expressions', () => {

  it('are JMESPath, with null read as undefined', () => {
    expect(compile('a.b[1]')({ a: { b: [1, 2] } })).toBe(2)
    expect(compile('a.missing')({ a: {} })).toBeUndefined()
  })

  it('call registered helpers, nested, with numbers and raw strings as arguments', () => {
    expect(compile("@concat('M', @fixed(mag, 1), ' ', @title(region))")({ mag: 4.83, region: 'VANUATU REGION' })).toBe('M4.8 Vanuatu Region')
    expect(compile('@iso(@epochMs(t))')({ t: '2026-11-28T23:31:36.279Z' })).toBe('2026-11-28T23:31:36.279Z')
    expect(compile('@round(x, 2)')({ x: 1.23456 })).toBe(1.23)
    expect(compile("@join(list, '+')")({ list: ['usgs', 'emsc'] })).toBe('usgs+emsc')
    expect([compile('@bool(x)')({ x: 1 }), compile('@number(x)')({ x: '4.5' }), compile('@string(x)')({ x: 2096890 })]).toEqual([true, 4.5, '2096890'])
    expect(compile("@coalesce(a, b, 'none')")({ b: 'second' })).toBe('second')
  })

  it('never make half a key: concat with a missing part is undefined', () => {
    expect(compile("@concat('usgs/', net)")({})).toBeUndefined()
  })

  it('fail at load for a helper that is not registered, or a broken expression', () => {
    expect(() => compile('@shell(x)')).toThrow(ExpressionError)
    expect(() => compile('a[?b==')).toThrow(ExpressionError)
    expect(() => compile("@concat('a', b")).toThrow(ExpressionError)
    expect(HELPER_NAMES).toEqual(expect.arrayContaining(['epochMs', 'concat', 'title']))
  })
})

describe('compileTranslation', () => {

  const translation = compileTranslation({
    entities: [{ type: 'Quake', from: 'features', key: "@concat('x:', id)", properties: { magnitude: 'mag', where: 'place' } }],
    relations: [{ type: 'locatedBy', from: 'features[?net]', source: { type: 'Quake', key: "@concat('x:', id)" }, target: { type: 'Agency', key: 'net' } }],
    occurrences: [{ type: 'Felt', from: 'reports', on: { type: 'Quake', key: "@concat('x:', event)" }, at: '@epochMs(time)', magnitude: 'level', label: 'place', attrs: { level: 'level' } }],
  })

  it('reads entities, relations and occurrences, and drops items it cannot key', () => {
    const out = translation.translate({ features: [{ id: 'a', mag: 4, place: 'P', net: 'us' }, { mag: 3 }], reports: [{ event: 'a', time: '2026-01-01T00:00:00Z', level: 2, place: 'Q' }, { level: 1 }] }, rekeyer([{ kind: 'mapping', type: 'Agency', table: { us: 'NEIC' } }]))
    expect(out.contribution.entities).toEqual([{ type: 'Quake', key: 'x:a', props: { magnitude: 4, where: 'P' } }])
    expect(out.contribution.relations).toEqual([{ type: 'locatedBy', from: { type: 'Quake', key: 'x:a' }, to: { type: 'Agency', key: 'NEIC' } }])
    expect(out.occurrences).toEqual([{ type: 'Felt', on: { type: 'Quake', key: 'x:a' }, at: Date.parse('2026-01-01T00:00:00Z'), magnitude: 2, label: 'Q', attrs: { level: 2 } }])
    expect(out.dropped).toBe(2)
  })

  it('names the binding whose expression cannot be read', () => {
    expect(() => compileTranslation({ entities: [{ type: 'Q', from: 'x', key: '@nope(id)' }] })).toThrow(/entities\[0\]\.key/)
  })
})

describe('resolve', () => {

  const fact = (key: string, props: Record<string, number | string>) => ({ type: 'Quake', key, props })
  const usgs = [fact('u1', { lat: -13.88, lon: 169.45, t: 1000, mag: 4.8, id: 'u1' }), fact('u2', { lat: 2.62, lon: 95.47, t: 50000, mag: 3.9, id: 'u2' })]
  const emsc = [fact('e1', { lat: -13.88, lon: 169.45, t: 1000, mag: 4.8, src: '209' }), fact('e2', { lat: 2.59, lon: 95.5, t: 47500, mag: 3.6, src: '210' })]
  const byInput = new Map([['usgs', usgs], ['emsc', emsc]])
  const service: ServiceResolver = { kind: 'service', type: 'Quake', from: 'usgs', to: 'emsc', endpoint: 'eventid', send: 'id', when: { property: 'mag', atLeast: 4.5 }, answer: { key: 'k' }, matchOn: 'src' }
  const resolvers: Resolver[] = [
    { kind: 'service' as const, type: 'Quake', from: 'usgs', to: 'emsc', endpoint: 'eventid', send: 'id', when: { property: 'mag', atLeast: 4.5 }, answer: { key: 'k' }, matchOn: 'src' },
    { kind: 'association' as const, type: 'Quake', between: ['usgs', 'emsc'] as [string, string], properties: { lat: 'lat', lon: 'lon', time: 't', magnitude: 'mag' } },
  ]

  it('pairs by the service\'s answer first, then by the rule for what it was not asked about', () => {
    const resolution = resolve(byInput, resolvers, new Map([['Quake\u0000u1', { key: '209', misfit: 1.2 }]]))
    expect(resolution.groups.get('Quake')).toEqual([['u1', 'e1'], ['u2', 'e2']])
    expect([resolution.matches.get('u1')?.method, resolution.matches.get('u2')?.method]).toEqual(['service', 'rule'])
  })

  it('leaves an entity alone when the service found no counterpart, and asks only above its threshold', () => {
    expect(resolve(byInput, resolvers, new Map([['Quake\u0000u1', { key: null }]])).groups.get('Quake')).toEqual([['u2', 'e2']])
    expect(toAsk(byInput, service, new Set()).map((f) => f.key)).toEqual(['u1'])
    expect(toAsk(byInput, service, new Set(['Quake\u0000u1']))).toEqual([])
  })
})

describe('projection and windowing', () => {

  it('projects a world to nodes, links and activities, labelled and with derived attrs', () => {
    const world = new World({ precedence: ['a', 'b'] })
    world.set('a', { entities: [{ type: 'Quake', key: 'q', props: { mag: 4 } }, { type: 'Region', key: 'R', props: {} }], relations: [{ type: 'in', from: { type: 'Quake', key: 'q' }, to: { type: 'Region', key: 'R' } }] })
    world.set('b', { entities: [{ type: 'Quake', key: 'q', props: { mag: 4.2 } }], relations: [] })
    const projection = compileProjection({ labels: { Quake: "@concat('M', @fixed(mag, 1))" }, attrs: { lens: "@join(sources, '+')" } })
    const graph = projection.graph(world)
    expect(graph.nodes.find((n) => n.id === 'Quake:q')).toEqual({ id: 'Quake:q', kind: 'Quake', label: 'M4.0', attrs: { mag: 4, lens: 'a+b' }, provenance: { sources: ['a', 'b'] } })
    expect(graph.links).toEqual([{ source: 'Quake:q', target: 'Region:R', kind: 'in' }])
    expect(projection.activity(world, { type: 'Felt', on: { type: 'Quake', key: 'q' }, at: 5 }, 'x', 10)).toEqual({ id: 'x', kind: 'Felt', at: new Date(5).toISOString(), node: 'Quake:q' })
    expect(projection.activity(world, { type: 'Felt', on: { type: 'Quake', key: 'nope' } }, 'y', 10)).toBeUndefined()
  })

  it('counts a fast stream per entity over its window and lets through only a sample', () => {
    const windower = new Windower()
    const felt = (key: string) => ({ type: 'Felt', on: { type: 'Quake', key }, window: { seconds: 10, sample: 2, countAs: 'felt' } })
    const passed = windower.add([felt('a'), felt('a'), felt('a'), felt('b'), { type: 'Other', on: { type: 'Quake', key: 'a' } }], 0)
    expect(passed.map((o) => [o.type, 'key' in o.on && o.on.key])).toEqual([['Felt', 'a'], ['Felt', 'a'], ['Felt', 'b'], ['Other', 'a']])
    expect(windower.counts(5000)).toEqual([{ ref: { type: 'Quake', key: 'a' }, property: 'felt', count: 3 }, { ref: { type: 'Quake', key: 'b' }, property: 'felt', count: 1 }])
    expect(windower.counts(11000)).toEqual([])
    expect(windower.add([felt('a')], 11000)).toHaveLength(1)
  })
})
