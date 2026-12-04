import fs from 'fs'
import os from 'os'
import path from 'path'
import { describe, expect, it, vi } from 'vitest'
import OracleRegistry, { ConfiguredSource } from '../OracleRegistry'
import { OracleAdapter } from '../OracleAdapter'
import { defineOracle } from '../inprocess/defineOracle'
import { DEFAULT_POLICY } from '../boundary'
import { FeaturedContexts } from '../featured'
import { SourcesConfigSchema } from '../config'
import { buildRegistry, reloadSources } from '..'

const adapter = (id: string, closed: string[]): OracleAdapter => ({
  ...defineOracle({
    id, label: id,
    contexts: [{ id: 'main', label: 'Main', streamable: true, kinds: { node: [{ kind: 'service', label: 'Service' }] }, open: () => () => {} }],
  }),
  close: () => { closed.push(id) },
})

const source = (id: string, signature: string, closed: string[], made: string[]): ConfiguredSource => ({
  id, signature, policy: DEFAULT_POLICY, create: () => { made.push(id); return adapter(id, closed) },
})

const open = async (registry: OracleRegistry, oracle: string) => (await registry.prepare({ oracle, context: 'main', params: {} })).start(() => {})

describe('reconfiguring the registry', () => {

  it('keeps unchanged sources, adds new ones, and replaces or removes the rest, reporting each', () => {
    const closed: string[] = [], made: string[] = []
    const registry = new OracleRegistry()
    registry.register(adapter('fixed', closed))
    registry.reconfigure({ sources: [source('a', '1', closed, made), source('b', '1', closed, made), source('c', '1', closed, made)] })
    made.length = 0

    const changes = registry.reconfigure({ sources: [source('a', '1', closed, made), source('b', '2', closed, made), source('d', '1', closed, made)] })

    expect(changes).toEqual({ added: ['d'], removed: ['c'], replaced: ['b'], kept: ['a'], ontology: false })
    expect(made).toEqual(['b', 'd'])
    expect(closed.sort()).toEqual(['b', 'c'])
    expect(registry.ids()).toEqual(['fixed', 'a', 'b', 'd'])
  })

  it('never lets configuration take the id of a source registered for good, or one id twice', () => {
    const closed: string[] = [], made: string[] = []
    const registry = new OracleRegistry()
    registry.register(adapter('fixed', closed))
    const changes = registry.reconfigure({ sources: [source('fixed', '1', closed, made), source('a', '1', closed, made), source('a', '2', closed, made)] })
    expect(changes.added).toEqual(['a'])
    expect(made).toEqual(['a'])
    expect(registry.ids()).toEqual(['fixed', 'a'])
  })

  it('lets feeds already open run on the retired adapter, and closes it after the last of them', async () => {
    const closed: string[] = [], made: string[] = []
    const registry = new OracleRegistry()
    registry.reconfigure({ sources: [source('a', '1', closed, made)] })
    const first = await open(registry, 'a'), second = await open(registry, 'a')

    registry.reconfigure({ sources: [source('a', '2', closed, made)] })
    expect(closed).toEqual([])
    first(); first()
    expect(closed).toEqual([])
    second()
    expect(closed).toEqual(['a'])

    const third = await open(registry, 'a')
    registry.reconfigure({ sources: [] })
    third()
    expect(closed).toEqual(['a', 'a'])
  })

  it('does not count a feed that failed to open', async () => {
    const closed: string[] = []
    const registry = new OracleRegistry()
    const failing: OracleAdapter = { ...adapter('a', closed), open: () => { throw new Error('refused') } }
    registry.reconfigure({ sources: [{ id: 'a', signature: '1', policy: DEFAULT_POLICY, create: () => failing }] })
    await expect(open(registry, 'a')).rejects.toThrow('refused')
    registry.reconfigure({ sources: [] })
    expect(closed).toEqual(['a'])
  })

  it('replaces the operator ontology, saying whether it changed', () => {
    const registry = new OracleRegistry()
    const ontology = { version: '1.0.0', entities: [{ type: 'service', key: ['id'], label: 'Service' }] }
    expect(registry.reconfigure({ sources: [], ontology }).ontology).toBe(true)
    expect(registry.reconfigure({ sources: [], ontology }).ontology).toBe(false)
    expect(registry.reconfigure({ sources: [] }).ontology).toBe(false)
    expect(registry.reconfigure({ sources: [], ontology: undefined }).ontology).toBe(true)
  })
})

describe('reloading the configuration files', () => {

  const remote = (id: string, label = id) => ({ id, adapter: 'http-sse', baseUrl: 'http://127.0.0.1:1', label })

  const files = (sources: unknown, ontology?: unknown) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eventsgraph-reload-'))
    const sourcesPath = path.join(dir, 'sources.json'), ontologyPath = path.join(dir, 'ontology.json')
    const write = (next: unknown, nextOntology?: unknown) => {
      fs.writeFileSync(sourcesPath, typeof next === 'string' ? next : JSON.stringify(next))
      if (nextOntology === undefined) { fs.rmSync(ontologyPath, { force: true }) } else { fs.writeFileSync(ontologyPath, JSON.stringify(nextOntology)) }
    }
    write(sources, ontology)
    return { sourcesPath, ontologyPath, write }
  }

  const refuseFetch = { fetch: vi.fn(async () => { throw new Error('offline') }) }

  it('adds, replaces and removes configured sources, and the featured contexts with them', () => {
    const { sourcesPath, ontologyPath, write } = files({ oracles: [remote('one'), remote('two')] })
    const registry = buildRegistry(SourcesConfigSchema.parse({ oracles: [remote('one'), remote('two')] }), { remote: refuseFetch as never })
    const featured = new FeaturedContexts([])
    const before = registry.ids()

    write({ oracles: [remote('one'), remote('two', 'Two, renamed'), remote('three')], featured: [{ oracle: 'three', context: 'main' }] })
    const reloaded = reloadSources({ registry, featured, deps: { remote: refuseFetch as never }, sourcesPath, ontologyPath })

    expect(reloaded).toMatchObject({ ok: true, changes: { added: ['three'], removed: [], replaced: ['two'], ontology: false } })
    expect(reloaded.ok && reloaded.changes.kept).toEqual(expect.arrayContaining(['one']))
    expect(registry.ids()).toEqual([...before, 'three'])
    expect(featured.served([{ oracle: { id: 'three', label: '3' }, contexts: [{ id: 'main', label: 'Main', streamable: false, fields: [], params: { type: 'object', properties: {} } }] }] as never)).toHaveLength(1)

    write({ oracles: [remote('one')] })
    expect(reloadSources({ registry, featured, deps: { remote: refuseFetch as never }, sourcesPath, ontologyPath })).toMatchObject({ ok: true, changes: { removed: ['two', 'three'] } })
  })

  it('refuses an invalid file, and keeps what runs', () => {
    const { sourcesPath, ontologyPath, write } = files({ oracles: [remote('one')] })
    const registry = buildRegistry(SourcesConfigSchema.parse({ oracles: [remote('one')] }), { remote: refuseFetch as never })
    const featured = new FeaturedContexts([])
    const before = registry.ids()

    write('{ not json')
    expect(reloadSources({ registry, featured, sourcesPath, ontologyPath })).toMatchObject({ ok: false, reason: expect.stringContaining('could not be read') })
    write({ oracles: [{ id: 'one' }] })
    expect(reloadSources({ registry, featured, sourcesPath, ontologyPath })).toMatchObject({ ok: false, reason: expect.stringContaining('is invalid') })
    write({ oracles: [] }, { version: 'not a version' })
    expect(reloadSources({ registry, featured, sourcesPath, ontologyPath })).toMatchObject({ ok: false, reason: expect.stringContaining('ontology.json is invalid') })
    expect(registry.ids()).toEqual(before)
  })

  it('takes up a new operator ontology', () => {
    const { sourcesPath, ontologyPath, write } = files({ oracles: [] })
    const registry = buildRegistry()
    write({ oracles: [] }, { version: '2.0.0', entities: [{ type: 'service', key: ['id'], label: 'Microservice' }] })
    expect(reloadSources({ registry, featured: new FeaturedContexts([]), sourcesPath, ontologyPath })).toMatchObject({ ok: true, changes: { ontology: true } })
    expect(registry.ontology().version).toBe('2.0.0')
  })
})
