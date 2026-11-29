import { describe, expect, it } from 'vitest'
import { Asset, ViewOverlay, ViewSpec } from '../../contract'
import { ViewContext, checkView, effectiveViews, layerViews } from '../views'

const space = { system: 'spherical' as const, lat: { property: 'lat' }, lon: { property: 'lon' }, projection: 'table' as const }

const table: ViewSpec = {
  id: 'table', label: 'Map table', space, scale: { metres: 1.5, height: 1 },
  foundation: [{ id: 'coast', primitive: 'lines', asset: 'coast', style: { color: '#fff', opacity: 0.7 } }, { id: 'grid', primitive: 'grid', generate: { step: 30 } }],
  layers: [{ id: 'drops', label: 'Drop lines', band: 'derived', derive: 'dropLine', select: { type: 'Quake' }, style: { color: '#888', opacity: 0.4 } }],
  navigation: { desktop: 'orbit', headset: 'grab' },
}

const globe: ViewSpec = { id: 'globe', label: 'Globe', space: { ...space, projection: 'globe' } }

// Each row: the source's views, the operator's overlays for every context then for this one, and what comes out.
const RULES: Array<{ rule: string, source: ViewSpec[], overlays: Array<ViewOverlay | undefined>, expect: (views: ViewSpec[]) => unknown, equals: unknown }> = [
  { rule: 'no overlay keeps the source\'s views in order', source: [table, globe], overlays: [], expect: (v) => v.map((x) => x.id), equals: ['table', 'globe'] },
  { rule: 'an overlay view with a known id patches it field by field', source: [table], overlays: [{ views: [{ id: 'table', label: 'Pacific table' }] }], expect: (v) => [v[0].label, v[0].scale, v[0].foundation?.length], equals: ['Pacific table', { metres: 1.5, height: 1 }, 2] },
  { rule: 'nested objects patch key by key', source: [table], overlays: [{ views: [{ id: 'table', scale: { metres: 2 }, navigation: { desktop: 'fly' } }] }], expect: (v) => [v[0].scale, v[0].navigation], equals: [{ metres: 2, height: 1 }, { desktop: 'fly', headset: 'grab' }] },
  { rule: 'a space of the same system patches axis by axis', source: [table], overlays: [{ views: [{ id: 'table', space: { ...space, centreLon: -30 } }] }], expect: (v) => v[0].space, equals: { ...space, centreLon: -30 } },
  { rule: 'a space of another system replaces it', source: [table], overlays: [{ views: [{ id: 'table', space: { system: 'cartesian', x: { property: 'magnitude' } } }] }], expect: (v) => v[0].space, equals: { system: 'cartesian', x: { property: 'magnitude' } } },
  { rule: 'a foundation entry with a known id patches it, its style key by key', source: [table], overlays: [{ views: [{ id: 'table', foundation: [{ id: 'coast', primitive: 'lines', style: { opacity: 0.3 } }] }] }], expect: (v) => v[0].foundation?.[0], equals: { id: 'coast', primitive: 'lines', asset: 'coast', style: { color: '#fff', opacity: 0.3 } } },
  { rule: 'one layer can be patched alone', source: [table], overlays: [{ views: [{ id: 'table', layers: [{ id: 'drops', visible: false }] }] }], expect: (v) => [v[0].layers?.[0].visible, v[0].layers?.[0].label, v[0].layers?.[0].style], equals: [false, 'Drop lines', { color: '#888', opacity: 0.4 }] },
  { rule: 'a new layer or entry is added at the end', source: [table], overlays: [{ views: [{ id: 'table', layers: [{ id: 'big', label: 'Big', select: { type: 'Quake' } }] }] }], expect: (v) => v[0].layers?.map((l) => l.id), equals: ['drops', 'big'] },
  { rule: 'remove inside a view drops inherited entries and layers by id', source: [table], overlays: [{ views: [{ id: 'table', remove: ['grid', 'drops'] }] }], expect: (v) => [v[0].foundation?.map((f) => f.id), v[0].layers, v[0].remove], equals: [['coast'], [], undefined] },
  { rule: 'remove then re-add replaces an entry whole', source: [table], overlays: [{ views: [{ id: 'table', remove: ['coast'], foundation: [{ id: 'coast', primitive: 'surface' }] }] }], expect: (v) => v[0].foundation, equals: [{ id: 'grid', primitive: 'grid', generate: { step: 30 } }, { id: 'coast', primitive: 'surface' }] },
  { rule: 'an overlay view with a new id is added', source: [table], overlays: [{ views: [globe] }], expect: (v) => v.map((x) => x.id), equals: ['table', 'globe'] },
  { rule: 'overlay remove drops a view', source: [table, globe], overlays: [{ remove: ['table'] }], expect: (v) => v.map((x) => x.id), equals: ['globe'] },
  { rule: 'default moves a view first, replacing the default view', source: [table, globe], overlays: [{ default: 'globe' }], expect: (v) => v.map((x) => x.id), equals: ['globe', 'table'] },
  { rule: 'default may name a view the same overlay adds', source: [table], overlays: [{ views: [globe], default: 'globe' }], expect: (v) => v.map((x) => x.id), equals: ['globe', 'table'] },
  { rule: 'every context\'s overlay applies before this context\'s, which wins', source: [table], overlays: [{ views: [{ id: 'table', label: 'Global' }] }, { views: [{ id: 'table', label: 'Local' }] }], expect: (v) => v[0].label, equals: 'Local' },
  { rule: 'a context with no source views can be given some', source: [], overlays: [undefined, { views: [globe] }], expect: (v) => v.map((x) => x.id), equals: ['globe'] },
  { rule: 'a source view never carries remove', source: [{ ...table, remove: ['coast'] }], overlays: [], expect: (v) => [v[0].remove, v[0].foundation?.length], equals: [undefined, 2] },
]

describe('view merge rules', () => {
  RULES.forEach(({ rule, source, overlays, expect: pick, equals }) => {
    it(rule, () => { expect(pick(layerViews(source, overlays))).toEqual(equals) })
  })
})

const ASSETS: Asset[] = [{ id: 'coast', primitive: 'lines', file: 'assets/coast.json', credit: 'Coast', licence: 'public domain' }]

const context: ViewContext = {
  properties: new Set(['lat', 'lon', 'depthKm', 'magnitude', 'lens']),
  types: new Set(['Quake', 'Region']),
  relations: new Set(['inRegion']),
  assets: new Map(ASSETS.map((asset) => [asset.id, asset])),
}

describe('checkView', () => {

  it('passes a view that names only declared properties, types, relations and catalogue assets', () => {
    expect(checkView({ ...table, layers: [...(table.layers ?? []), { id: 'emsc', label: 'EMSC', parent: 'type:Quake', select: { type: 'Quake', where: { lens: 'emsc' } } }, { id: 'relation:inRegion', label: 'In', of: 'links', select: { type: 'inRegion' } }] }, context)).toEqual([])
  })

  it('names every problem: incomplete, undeclared property, unknown type, missing or mismatched asset, orphan sub-layer', () => {
    const problems = checkView({
      id: 'bad',
      space: { system: 'cartesian', x: { property: 'secret' } },
      foundation: [{ id: 'a', primitive: 'lines' }, { id: 'b', primitive: 'lines', asset: 'nope' }, { id: 'c', primitive: 'labels', asset: 'coast' }],
      layers: [{ id: 'l', label: 'L', select: { type: 'Station', where: { owner: 'x' } }, filter: { property: 'mag', label: 'M', domain: [0, 1] }, parent: 'ghost' }],
    }, context)
    expect(problems).toEqual([
      'it has no label or no space',
      'an axis names property secret, which the context does not declare',
      'foundation a names no asset',
      'foundation b names asset nope, which is not in the catalogue',
      'foundation c draws labels from a lines asset',
      'layer l selects type Station, which the context does not declare',
      'layer l names property owner, which the context does not declare',
      'layer l\'s filter names property mag, which the context does not declare',
      'layer l is under ghost, which is no layer',
    ])
  })

  it('leaves out and reports the views that fail, and keeps the rest', () => {
    const reported: string[] = []
    const views = effectiveViews([table, { ...globe, space: { ...space, lat: { property: 'latitude' } } }], [], context, (view) => reported.push(view))
    expect([views.map((v) => v.id), reported]).toEqual([['table'], ['globe']])
  })
})
