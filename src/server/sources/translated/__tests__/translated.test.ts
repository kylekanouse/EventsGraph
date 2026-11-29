import fs from 'fs'
import path from 'path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Payload, PayloadSchema } from '../../../../contract'
import World from '../../../../compose/World'
import { FROZEN, USGS_FEATURES, fakeFetch, summaryOf } from '../../builtin/__tests__/fixtures'
import { SourcesConfigSchema, TranslatedSourceConfig } from '../../config'
import TranslatedOracle from '../TranslatedOracle'
import { buildRegistry } from '../..'
import { FileSystem, SocketLike } from '../transports'

const NOW = Date.parse('2026-11-29T01:00:00Z')

const usgsFeature = (id: string, props: Record<string, unknown>, coordinates: [number, number, number]) => ({ type: 'Feature', id, geometry: { type: 'Point', coordinates }, properties: { type: 'earthquake', ...props } })

const files = (text: () => string): FileSystem => ({ stat: async () => ({ size: Buffer.byteLength(text()) }), read: async (_path, start, end) => Buffer.from(text()).subarray(start, end).toString('utf8') })

const example = (): TranslatedSourceConfig => SourcesConfigSchema.parse(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../../examples/translated/quakes.sources.json'), 'utf8'))).oracles[0] as TranslatedSourceConfig


beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW)
})

afterEach(() => { vi.useRealTimers() })

describe('the earthquake world from configuration', () => {

  it('builds the world the retired in-code oracle built from the same answers: the same quakes, merged the same way, with the same regions, centres and relations', async () => {
    const oracle = new TranslatedOracle(example(), { fetch: fakeFetch() as never, files: files(() => ''), now: () => Date.now() })
    const close = oracle.open(oracle.manifest().contexts[0], {}, () => {})
    await vi.advanceTimersByTimeAsync(10)
    await vi.advanceTimersByTimeAsync(1000)

    const configured = summaryOf((oracle as unknown as { _hub: { _world: World } })._hub._world)
    expect(configured).toEqual({ entities: FROZEN.entities, relations: FROZEN.relations })
    expect(configured.entities.find((e) => e.id === 'Quake:usgs:us6000ue7w')?.aliases).toEqual(['emsc:20261128_0000382', 'usgs:us6000ue7w'])
    expect(configured.entities.some((e) => e.id === 'Quake:usgs:test-blast')).toBe(false)
    expect(configured.entities.filter((e) => e.id.startsWith('Agency:')).map((e) => e.id)).toEqual(['Agency:emsc/BMKG', 'Agency:NEIC', 'Agency:usgs/ak'])
    close()
  })

  it('serves the context as a contract source: a snapshot, then deltas, and announces only quakes that appear after the first full load', async () => {
    let features: unknown[] = USGS_FEATURES
    const fetch = async (url: string) => url.includes('earthquake.usgs.gov') ? { ok: true, status: 200, json: async () => ({ features }) } : fakeFetch()(url)
    const oracle = new TranslatedOracle(example(), { fetch: fetch as never, files: files(() => ''), now: () => Date.now() })
    const payloads: Payload[] = []
    const close = oracle.open(oracle.manifest().contexts[0], {}, (payload) => payloads.push(payload as Payload))
    await vi.advanceTimersByTimeAsync(1000)
    features = [...USGS_FEATURES, usgsFeature('test-ak-2', { mag: 2.9, place: 'test place, Alaska', time: NOW - 60000, net: 'ak' }, [-150.3, 61.3, 20])]
    await vi.advanceTimersByTimeAsync(60000)
    payloads.forEach((payload) => expect(PayloadSchema.safeParse(payload).success).toBe(true))
    expect(payloads[0].type).toBe('snapshot')
    expect(payloads.filter((p) => p.type === 'activity').map((p) => p.type === 'activity' && [p.activity.kind, p.activity.node])).toEqual([['QuakeDetected', 'Quake:usgs:test-ak-2']])
    const added = payloads.flatMap((p) => p.type === 'delta' ? p.delta.upsertNodes ?? [] : []).filter((n) => n.id === 'Quake:usgs:us6000ue7w').at(-1)
    expect(added).toMatchObject({ kind: 'Quake', label: 'M4.8 Vanuatu Region', attrs: { lens: 'both', magnitude: 4.8 } })
    close()
  })
})

describe('a JSON-lines log source', () => {

  it('attaches its occurrences to entities another source defined, windowed into a count and a sample', async () => {
    let log = ''
    const oracle = new TranslatedOracle(example(), { fetch: fakeFetch() as never, files: files(() => log), now: () => Date.now() })
    const payloads: Payload[] = []
    const close = oracle.open(oracle.manifest().contexts[0], {}, (payload) => payloads.push(payload as Payload))
    await vi.advanceTimersByTimeAsync(1000)
    log = Array.from({ length: 8 }, (_v, i) => JSON.stringify({ event: 'us6000ue7w', time: '2026-11-29T00:59:0' + i + 'Z', place: `Town ${i}`, intensity: 3 })).join('\n') + '\n'
      + JSON.stringify({ event: 'not-a-quake', time: '2026-11-29T00:59:00Z', place: 'Nowhere', intensity: 1 }) + '\n'
    await vi.advanceTimersByTimeAsync(2000)
    const felt = payloads.flatMap((p) => p.type === 'activity' && p.activity.kind === 'FeltReport' ? [p.activity] : [])
    expect(felt).toHaveLength(5)
    expect(felt[0]).toMatchObject({ node: 'Quake:usgs:us6000ue7w', label: 'Felt in Town 0', attrs: { intensity: 3 } })
    const counted = payloads.flatMap((p) => p.type === 'delta' ? p.delta.upsertNodes ?? [] : []).filter((n) => n.id === 'Quake:usgs:us6000ue7w').at(-1)
    expect(counted?.attrs?.feltReports).toBe(8)
    close()
  })
})

describe('a pushed source', () => {

  it('keeps entities a websocket pushes, and catches up from its snapshot endpoint', async () => {
    const sockets: SocketLike[] = []
    const config = SourcesConfigSchema.parse({
      oracles: [{
        id: 'pushed', adapter: 'translated', endpoints: { live: 'https://stream.example.com/socket', recent: 'https://stream.example.com/recent' },
        inputs: [{ id: 'stream', transport: { kind: 'ws-json', endpoint: 'live', snapshot: 'recent' }, translate: { entities: [{ type: 'Sensor', from: 'readings', key: 'sensor', properties: { level: 'level' } }] } }],
        context: { id: 'live', label: 'Live', fields: { node: ['level'] } },
      }],
    }).oracles[0] as TranslatedSourceConfig
    const fetch = async () => ({ ok: true, status: 200, json: async () => ({ readings: [{ sensor: 'a', level: 1 }] }) })
    const oracle = new TranslatedOracle(config, { fetch: fetch as never, openSocket: () => { const s: SocketLike = { onmessage: null, onclose: null, onerror: null, close: () => {} }; sockets.push(s); return s }, now: () => Date.now() })
    const payloads: Payload[] = []
    const close = oracle.open(oracle.manifest().contexts[0], {}, (payload) => payloads.push(payload as Payload))
    await vi.advanceTimersByTimeAsync(10)
    sockets[0].onmessage?.({ data: JSON.stringify({ readings: [{ sensor: 'b', level: 7 }] }) })
    await vi.advanceTimersByTimeAsync(10)
    const nodes = payloads.flatMap((p) => p.type === 'delta' ? p.delta.upsertNodes ?? [] : [])
    expect(nodes.map((n) => [n.id, n.attrs?.level])).toEqual([['Sensor:a', 1], ['Sensor:b', 7]])
    sockets[0].onclose?.()
    await vi.advanceTimersByTimeAsync(1000)
    expect(sockets).toHaveLength(2)
    close()
  })
})

describe('translated source configuration', () => {

  it('serves its context through the registry with its declared fields as the policy, so its views survive', async () => {
    const registry = buildRegistry(SourcesConfigSchema.parse(JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../../examples/translated/quakes.sources.json'), 'utf8'))), { translated: { fetch: fakeFetch() as never, files: files(() => '') } })
    const context = (await registry.manifests()).find((m) => m.oracle.id === 'quakes-config')?.contexts[0]
    expect(context?.views?.map((v) => v.id)).toEqual(['table', 'globe'])
    expect(context?.fields?.node?.map((f) => typeof f === 'string' ? f : f.key)).toContain('lens')
  })

  it('refuses an unknown helper, a broken expression, a missing endpoint and an unknown input', () => {
    const base = example()
    const withInputs = (inputs: unknown[]) => ({ oracles: [{ ...base, inputs }] })
    const usgs = base.inputs[0]
    expect(SourcesConfigSchema.safeParse(withInputs([{ ...usgs, translate: { entities: [{ type: 'Q', from: 'features', key: '@nope(id)' }] } }])).success).toBe(false)
    expect(SourcesConfigSchema.safeParse(withInputs([{ ...usgs, translate: { entities: [{ type: 'Q', from: 'features[?', key: 'id' }] } }])).success).toBe(false)
    expect(SourcesConfigSchema.safeParse(withInputs([{ ...usgs, transport: { kind: 'http-json', endpoint: 'missing', intervalSec: 60 } }])).success).toBe(false)
    expect(SourcesConfigSchema.safeParse({ oracles: [{ ...base, resolvers: [{ kind: 'association', type: 'Quake', between: ['usgs', 'nobody'], properties: { lat: 'lat', lon: 'lon', time: 'timeMs' } }] }] }).success).toBe(false)
    expect(SourcesConfigSchema.safeParse({ oracles: [{ ...base, endpoints: { ...base.endpoints, bad: 'file:///etc/passwd' } }] }).success).toBe(false)
  })
})
