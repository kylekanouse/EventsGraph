import fs from 'fs'
import path from 'path'
import { describe, expect, it } from 'vitest'
import type { ReferenceItem } from '../../../engine/scene/SceneRenderer'
import { SPHERE_RADIUS, place } from '../../space/systems'
import { SpaceSpec } from '../../space/view'
import { viewsFor } from '../../views'
import { CATALOGUE } from '../catalogue'
import { foundationControl, foundationLayers } from '../foundationControl'
import { generate } from '../generate'

const depth = { property: 'depthKm', domain: [0, 700] as [number, number], range: [1, 0.6] as [number, number] }
const globe: SpaceSpec = { system: 'spherical', projection: 'globe', lat: { property: 'lat' }, lon: { property: 'lon' }, radius: depth }
const table: SpaceSpec = { ...globe, projection: 'table', centreLon: 150 }

const segments = (items: ReferenceItem[]): Float32Array => {
  const lines = items.find((item) => item.kind === 'lines')
  return lines?.kind === 'lines' ? lines.segments : new Float32Array()
}

describe('generated foundations', () => {

  it('give a globe a sphere and a table a plane just under the surface', () => {
    expect(generate({ id: 's', primitive: 'surface' }, globe)[0]).toMatchObject({ kind: 'surface', shape: 'sphere' })
    expect(generate({ id: 's', primitive: 'surface' }, table)[0]).toMatchObject({ kind: 'surface', shape: 'plane', size: [2 * Math.PI * SPHERE_RADIUS, Math.PI * SPHERE_RADIUS] })
  })

  it('draw a graticule on the globe\'s surface', () => {
    const s = segments(generate({ id: 'g', primitive: 'grid', generate: { step: 30 } }, globe))
    expect(s.length).toBeGreaterThan(0)
    for (let i = 0; i < s.length; i += 3) { expect(Math.hypot(s[i], s[i + 1], s[i + 2])).toBeCloseTo(SPHERE_RADIUS, 3) }
  })

  it('cut catalogue lines where they cross the table\'s edge instead of drawing across the map', () => {
    // Longitude -30 is the edge of a table centred on 150.
    const s = segments(generate({ id: 'c', primitive: 'lines', asset: 'x' }, table, { lines: [[-32, 0, -28, 0, -20, 0]] }))
    expect(s.length).toBe(6)
    expect(Math.abs(s[3] - s[0])).toBeLessThan(100)
  })

  it('put depth bands where quakes of that depth sit, so a deeper quake hangs below them', () => {
    const items = generate({ id: 'd', primitive: 'bands', generate: { axis: 'radius', values: [70, 300], labels: ['70 km', '300 km'] } }, table)
    const s = segments(items)
    const levels = [...new Set(Array.from({ length: s.length / 3 }, (_v, i) => Number(s[i * 3 + 1].toFixed(3))))]
    expect(levels).toHaveLength(2)
    const deep = place(table, { lat: 0, lon: 150, depthKm: 600 })?.constrain.y as number
    expect(deep).toBeLessThan(Math.min(...levels))
    const labels = items.find((item) => item.kind === 'labels')
    expect(labels?.kind === 'labels' && labels.labels.map((l) => l.text)).toEqual(['70 km', '300 km'])
  })

  it('draw depth shells on a globe at the radius of their depth', () => {
    const s = segments(generate({ id: 'd', primitive: 'shells', generate: { values: [300] } }, globe))
    const r = place(globe, { lat: 0, lon: 0, depthKm: 300 })?.constrain.z as number
    expect(Math.hypot(s[0], s[1], s[2])).toBeCloseTo(r, 3)
  })

  it('draw a cartesian axis with ordinal ticks, and nothing for a primitive the space cannot hold', () => {
    const space: SpaceSpec = { system: 'cartesian', y: { property: 'tier', scale: 'ordinal', order: ['edge', 'core'], range: [0, 100] } }
    const items = generate({ id: 'a', primitive: 'axis', generate: { axis: 'y' } }, space)
    const ticks = items.find((item) => item.kind === 'labels')
    expect(ticks?.kind === 'labels' && ticks.labels.map((l) => [l.text, l.position[1]])).toEqual([['edge', 0], ['core', 100]])
    expect(generate({ id: 'a', primitive: 'axis', generate: { axis: 'y' } }, globe)).toEqual([])
  })
})

describe('the catalogue', () => {

  it('credits every asset, and each file carries the same credit', () => {
    Object.values(CATALOGUE).forEach((entry) => {
      expect(entry.credit).not.toBe('')
      expect(entry.licence).not.toBe('')
      const file = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../../public', entry.url), 'utf8')) as { credit: string, licence: string, lines: number[][] }
      expect([file.credit, file.licence]).toEqual([entry.credit, entry.licence])
      expect(file.lines.length).toBeGreaterThan(50)
    })
  })

  it('backs every asset the built-in views name', () => {
    const named = viewsFor('quakes', 'live').flatMap((view) => (view.foundation ?? []).flatMap((spec) => spec.asset ?? []))
    expect(named.length).toBeGreaterThan(0)
    named.forEach((id) => expect(CATALOGUE[id]).toBeDefined())
  })
})

describe('foundationControl', () => {

  const view = viewsFor('quakes', 'live')[0]

  it('loads each asset once, draws the foundation, and reports what it drew', async () => {
    const drawn: ReferenceItem[][] = [], reported: string[][] = [], loads: string[] = []
    const control = foundationControl({ setReference: (items) => drawn.push(items) }, (ids) => reported.push(ids), async (url) => { loads.push(url); return { lines: [[0, 0, 10, 10]] } })
    await control.setView(view)
    await control.setView(view)
    expect(loads).toHaveLength(2)
    expect(drawn[0].map((item) => item.id)).toEqual(expect.arrayContaining(['surface', 'graticule', 'coastlines', 'plates', 'depths']))
    expect(reported[0]).toEqual(['plates', 'coastlines', 'graticule', 'surface', 'depths'])
    await control.setView(undefined)
    expect(drawn[2]).toEqual([])
    expect(reported[2]).toEqual([])
  })

  it('applies the viewer\'s look without generating the geometry again', async () => {
    const drawn: ReferenceItem[][] = []
    const control = foundationControl({ setReference: (items) => drawn.push(items) }, () => {}, async () => ({ lines: [[0, 0, 10, 10]] }))
    await control.setView(view)
    await control.setLook({ visible: (id) => id !== 'surface', opacity: (id) => id === 'coastlines' ? 0.5 : 1 })
    const before = drawn[0].find((item) => item.id === 'coastlines'), after = drawn[1].find((item) => item.id === 'coastlines')
    expect(drawn[1].map((item) => item.id)).not.toContain('surface')
    expect(before?.kind === 'lines' && after?.kind === 'lines' && [after.segments === before.segments, after.opacity / before.opacity]).toEqual([true, 0.5])
  })

  it('leaves out an asset that fails to load, and lets a later view win', async () => {
    const drawn: ReferenceItem[][] = [], reported: string[][] = []
    const control = foundationControl({ setReference: (items) => drawn.push(items) }, (ids) => reported.push(ids), async (url) => {
      if (url.includes('pb2002')) { throw new Error('404') }
      return { lines: [] }
    })
    const first = control.setView(view)
    await control.setView(undefined)
    await first
    expect(drawn).toEqual([[]])
    await control.setView(view)
    expect(drawn[1].map((item) => item.id)).not.toContain('plates')
    expect(reported[1]).not.toContain('plates')
  })
})

describe('foundationLayers', () => {

  it('lists a view\'s foundation entries with their labels and the credits of their assets', () => {
    const layers = foundationLayers(viewsFor('quakes', 'live')[0])
    expect(layers.find((layer) => layer.id === 'plates')).toMatchObject({ label: 'Plate boundaries', credit: expect.stringMatching(/^Plate boundaries: Peter Bird/) })
    expect(layers.find((layer) => layer.id === 'graticule')?.credit).toBeUndefined()
  })
})
