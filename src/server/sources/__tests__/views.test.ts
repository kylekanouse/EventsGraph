import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import { ManifestSchema, creditLine } from '../../../contract'
import { BUILTIN_ASSETS, catalogueOf } from '../catalogue'
import { SourcesConfigSchema } from '../config'
import { withViews } from '../effectiveManifest'
import { buildRegistry } from '..'
import TranslatedOracle from '../translated/TranslatedOracle'
import { builtinSources } from '../builtin'

const quakesManifest = () => ManifestSchema.parse(new TranslatedOracle(builtinSources()[0]).manifest())

const served = (views: Record<string, unknown> = {}, policy?: { node: string[] }) => {
  const reported: string[] = []
  const manifest = withViews(policy ? { ...quakesManifest(), contexts: quakesManifest().contexts.map((c) => ({ ...c, fields: { ...c.fields, node: (c.fields?.node ?? []).filter((f) => policy.node.includes(typeof f === 'string' ? f : f.key)) } })) } : quakesManifest(),
    { overlays: views as never, assets: catalogueOf() }, (where, problems) => reported.push(`${where}: ${problems[0]}`))
  return { views: manifest.contexts[0].views ?? [], reported }
}

describe('the quakes views', () => {

  it('come only from the manifest, naming assets from the catalogue', () => {
    const { views, reported } = served()
    expect([views.map((v) => v.id), reported]).toEqual([['map', 'globe'], []])
    const assets = new Set(BUILTIN_ASSETS.map((asset) => asset.id))
    views.flatMap((v) => v.foundation ?? []).forEach((entry) => { if (entry.asset) { expect(assets.has(entry.asset)).toBe(true) } })
  })

  it('take an operator overlay that patches one layer, for every context or this one', () => {
    const { views } = served({ '*': { views: [{ id: 'map', layers: [{ id: 'drops', visible: false }] }] }, 'quakes/live': { views: [{ id: 'map', layers: [{ id: 'drops', opacity: 0.2 }] }] } })
    expect(views[0].layers?.find((layer) => layer.id === 'drops')).toMatchObject({ label: 'Drop lines', visible: false, opacity: 0.2 })
    expect(views[1].layers?.find((layer) => layer.id === 'drops')?.visible).toBeUndefined()
  })

  it('take an operator overlay that replaces the default view, without code', () => {
    const { views } = served({ 'quakes/live': { views: [{ id: 'atlantic', label: 'Atlantic table', space: { system: 'spherical', projection: 'table', lat: { property: 'lat' }, lon: { property: 'lon' }, centreLon: -30 } }], default: 'atlantic' } })
    expect(views.map((v) => v.id)).toEqual(['atlantic', 'map', 'globe'])
  })

  it('leave out a view that depends on a field the policy withholds, and say why', () => {
    const { views, reported } = served({}, { node: ['lat', 'lon', 'magnitude', 'lens'] })
    expect(views).toEqual([])
    expect(reported).toEqual(['quakes/live view map: an axis names property depthKm, which the context does not declare', 'quakes/live view globe: an axis names property depthKm, which the context does not declare'])
  })

  it('reach viewers through the registry, with the operator\'s overlay applied', async () => {
    const registry = buildRegistry(SourcesConfigSchema.parse({ views: { 'quakes/live': { default: 'globe' } } }))
    const manifest = (await registry.manifests()).find((m) => m.oracle.id === 'quakes')
    expect(manifest?.contexts[0].views?.map((v) => v.id)).toEqual(['globe', 'map'])
    expect(registry.assets().map((asset) => asset.id)).toEqual(['ne-110m-coastlines', 'sample-floor-plan', 'pb2002-boundaries', 'ne-110m-borders', 'ne-110m-land', 'curve-x-over-ln-x', 'curve-identity', 'landmarks-powers-of-ten', 'landmarks-power-exponents'])
  })
})

describe('the asset catalogue', () => {

  it('credits every built-in asset, and each data file carries the same credit', () => {
    BUILTIN_ASSETS.forEach((asset) => {
      expect(creditLine(asset)).toMatch(/\(.+\)$/)
      if (asset.primitive === 'image') {
        expect(fs.existsSync(path.resolve(__dirname, '../../../../public', asset.file))).toBe(true)
        return
      }
      const file = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../public', asset.file), 'utf8')) as { credit: string, licence: string, lines?: number[][], areas?: number[][][], labels?: unknown[] }
      expect([file.credit, file.licence]).toEqual([asset.credit, asset.licence])
      if (asset.primitive === 'labels') { expect(file.labels?.length).toBeGreaterThan(0); return }
      expect(asset.primitive === 'areas' ? file.areas?.length : (file.lines ?? []).flat().length / 2).toBeGreaterThan(50)
      expect(creditLine(asset)).toMatch(/\(.+\)$/)
    })
  })

  it('lets the operator add assets and replace built-in ones by id', () => {
    const merged = catalogueOf([{ id: 'ne-110m-coastlines', primitive: 'lines', file: 'assets/mine/coast.json', credit: 'Mine', licence: 'CC0' }, { id: 'rivers', primitive: 'lines', file: 'assets/rivers.json', credit: 'Rivers', licence: 'CC0' }])
    expect(merged.map((asset) => [asset.id, asset.credit])).toEqual([['ne-110m-coastlines', 'Mine'], ['sample-floor-plan', expect.any(String)], ['pb2002-boundaries', expect.any(String)], ['ne-110m-borders', expect.any(String)], ['ne-110m-land', expect.any(String)], ...['curve-x-over-ln-x', 'curve-identity', 'landmarks-powers-of-ten', 'landmarks-power-exponents'].map((id) => [id, expect.any(String)]), ['rivers', 'Rivers']])
  })

  it('refuses asset paths outside assets/, with dot segments or a scheme, assets without credit, and ids twice', () => {
    const asset = (file: string, credit: string = 'Credit') => ({ id: file.replace(/[^A-Za-z0-9._-]/g, '-').replace(/^[^A-Za-z0-9]+/, 'a'), primitive: 'lines', file, credit, licence: 'CC0' })
    ;['../secret.json', '/etc/passwd', 'https://example.com/a.json', 'assets/../x.json', 'assets/.hidden.json', 'public/a.json', 'assets/a b.json']
      .forEach((file) => expect(SourcesConfigSchema.safeParse({ assets: [asset(file)] }).success, file).toBe(false))
    expect(SourcesConfigSchema.safeParse({ assets: [asset('assets/a.json', '')] }).success).toBe(false)
    expect(SourcesConfigSchema.safeParse({ assets: [asset('assets/a.json'), { ...asset('assets/b.json'), id: asset('assets/a.json').id }] }).success).toBe(false)
    expect(SourcesConfigSchema.safeParse({ assets: [{ ...asset('assets/a.json'), id: 'https://example.com/a' }] }).success).toBe(false)
    expect(SourcesConfigSchema.safeParse({ assets: [asset('assets/foundation/rivers-110m.json')] }).success).toBe(true)
    expect(SourcesConfigSchema.safeParse({ assets: [{ ...asset('assets/plan.json'), primitive: 'image' }] }).success).toBe(false)
    expect(SourcesConfigSchema.safeParse({ assets: [{ ...asset('assets/plan.svg'), primitive: 'image' }] }).success).toBe(true)
  })

  it('takes overlays keyed * or oracle/context only', () => {
    expect(SourcesConfigSchema.safeParse({ views: { '*': {}, 'quakes/live': { default: 'globe' } } }).success).toBe(true)
    ;['quakes', 'a/b/c', ''].forEach((key) => expect(SourcesConfigSchema.safeParse({ views: { [key]: {} } }).success, key).toBe(false))
  })
})
