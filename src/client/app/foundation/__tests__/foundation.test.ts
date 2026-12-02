import { describe, expect, it } from 'vitest'
import type { ReferenceItem } from '../../../engine/scene/SceneRenderer'
import { SPHERE_RADIUS, place } from '../../space/systems'
import { SpaceSpec } from '../../../../contract'
import { quakeAssets, quakeViews } from '../../__tests__/quakeViews'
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

  const triangles = (items: ReferenceItem[]): Float32Array => {
    const fill = items.find((item) => item.kind === 'fill')
    return fill?.kind === 'fill' ? fill.triangles : new Float32Array()
  }

  const lons = (space: SpaceSpec, t: Float32Array): number[] => {
    const out: number[] = []
    for (let i = 0; i < t.length; i += 3) { out.push(space.system === 'spherical' && space.projection === 'table' ? t[i] / SPHERE_RADIUS * 180 / Math.PI + 150 : Math.atan2(t[i], t[i + 2]) * 180 / Math.PI + 150) }
    return out
  }

  it('fill an area across the antimeridian as one shape, not one spanning the other way round the world', () => {
    const t = triangles(generate({ id: 'land', primitive: 'areas', asset: 'x' }, table, { areas: [[[170, 60, -170, 60, -170, 70, 170, 70, 170, 60]]] }))
    expect(t.length).toBeGreaterThan(0)
    lons(table, t).forEach((lon) => expect(Math.abs(((lon - 180) % 360 + 540) % 360 - 180)).toBeLessThanOrEqual(10.001))
  })

  it('close an area that circles a pole through the pole, and fill it to there', () => {
    const ring = [-180, -70, -60, -70, 60, -70, 180, -70, -180, -70]
    const t = triangles(generate({ id: 'land', primitive: 'areas', asset: 'x' }, table, { areas: [[ring]] }))
    let south = 0
    for (let i = 2; i < t.length; i += 3) { south = Math.max(south, t[i]) }
    expect(south).toBeCloseTo(SPHERE_RADIUS * Math.PI / 2, 3)
  })

  it('drop no more than a sliver of an area at the table\'s edge, and draw nothing across the map', () => {
    // Longitude -30 is the edge of a table centred on 150.
    const t = triangles(generate({ id: 'land', primitive: 'areas', asset: 'x' }, table, { areas: [[[-40, 0, -20, 0, -20, 10, -40, 10, -40, 0]]] }))
    let area = 0
    for (let i = 0; i < t.length; i += 9) {
      expect(Math.max(t[i], t[i + 3], t[i + 6]) - Math.min(t[i], t[i + 3], t[i + 6])).toBeLessThan(100)
      area += Math.abs((t[i + 3] - t[i]) * (t[i + 8] - t[i + 2]) - (t[i + 6] - t[i]) * (t[i + 5] - t[i + 2])) / 2
    }
    const degree = SPHERE_RADIUS * Math.PI / 180
    expect(area / (degree * degree)).toBeGreaterThan(195)
    expect(area / (degree * degree)).toBeLessThanOrEqual(200.001)
  })

  it('fill areas on the globe in triangles small enough to follow its surface, fading on the far side', () => {
    const [fill] = generate({ id: 'land', primitive: 'areas', asset: 'x' }, globe, { areas: [[[0, 0, 40, 0, 40, 40, 0, 40, 0, 0]]] })
    expect(fill).toMatchObject({ kind: 'fill', facing: [0, 0, 0] })
    const t = triangles([fill])
    for (let i = 0; i < t.length; i += 9) {
      expect(Math.hypot((t[i] + t[i + 3] + t[i + 6]) / 3, (t[i + 1] + t[i + 4] + t[i + 7]) / 3, (t[i + 2] + t[i + 5] + t[i + 8]) / 3) / SPHERE_RADIUS).toBeGreaterThan(0.999)
    }
    expect(generate({ id: 'land', primitive: 'areas', asset: 'x' }, { system: 'cartesian' }, { areas: [[[0, 0, 1, 0, 1, 1, 0, 0]]] })).toEqual([])
  })

  it('dash a line set when its style asks, at a length set by the space', () => {
    const dashed = generate({ id: 'p', primitive: 'lines', asset: 'x', style: { dashed: true } }, globe, { lines: [[0, 0, 10, 10]] })[0]
    const solid = generate({ id: 'p', primitive: 'lines', asset: 'x' }, globe, { lines: [[0, 0, 10, 10]] })[0]
    expect(dashed.kind === 'lines' && dashed.dash?.[0]).toBeGreaterThan(0)
    expect(solid.kind === 'lines' && solid.dash).toBeUndefined()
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

const catalogue = new Map(quakeAssets.map((asset) => [asset.id, asset]))

describe('foundationControl', () => {

  const view = quakeViews()[0]

  it('loads each asset once, draws the foundation, and reports what it drew', async () => {
    const drawn: ReferenceItem[][] = [], reported: string[][] = [], loads: string[] = []
    const control = foundationControl({ setReference: (items) => drawn.push(items) }, () => catalogue, (ids) => reported.push(ids), async (url) => { loads.push(url); return { lines: [[0, 0, 10, 10]] } })
    await control.setView(view)
    await control.setView(view)
    expect(loads).toHaveLength(4)
    expect(drawn[0].map((item) => item.id)).toEqual(expect.arrayContaining(['surface', 'graticule', 'coastlines', 'borders', 'land', 'plates', 'depths']))
    expect(reported[0]).toEqual(['plates', 'coastlines', 'borders', 'land', 'graticule', 'surface', 'depths'])
    await control.setView(undefined)
    expect(drawn[2]).toEqual([])
    expect(reported[2]).toEqual([])
  })

  it('applies the viewer\'s look without generating the geometry again', async () => {
    const drawn: ReferenceItem[][] = []
    const control = foundationControl({ setReference: (items) => drawn.push(items) }, () => catalogue, () => {}, async () => ({ lines: [[0, 0, 10, 10]] }))
    await control.setView(view)
    await control.setLook({ visible: (id) => id !== 'surface', opacity: (id) => id === 'coastlines' ? 0.5 : 1 })
    const before = drawn[0].find((item) => item.id === 'coastlines'), after = drawn[1].find((item) => item.id === 'coastlines')
    expect(drawn[1].map((item) => item.id)).not.toContain('surface')
    expect(before?.kind === 'lines' && after?.kind === 'lines' && [after.segments === before.segments, after.opacity / before.opacity]).toEqual([true, 0.5])
  })

  it('leaves out an asset that fails to load, and lets a later view win', async () => {
    const drawn: ReferenceItem[][] = [], reported: string[][] = []
    const control = foundationControl({ setReference: (items) => drawn.push(items) }, () => catalogue, (ids) => reported.push(ids), async (url) => {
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
    const layers = foundationLayers(quakeViews()[0], catalogue)
    expect(layers.find((layer) => layer.id === 'plates')).toMatchObject({ label: 'Plate boundaries', credit: expect.stringMatching(/^Plate boundaries: Peter Bird/) })
    expect(layers.find((layer) => layer.id === 'graticule')?.credit).toBeUndefined()
  })
})

describe('foundations beyond geography', () => {

  const rings: SpaceSpec = { system: 'polar', radius: { property: 'hops', scale: 'ordinal', order: ['0', '1', '2'], range: [0, 220] } }
  const tiers: SpaceSpec = { system: 'cartesian', y: { property: 'tier', scale: 'ordinal', order: ['low', 'high'], range: [-100, 100], constraint: 'pull' } }

  it('draw shells in a polar space as rings at the radius axis\'s values, labelled', () => {
    const items = generate({ id: 'hops', primitive: 'shells', generate: { values: ['1', '2'], labels: ['direct', 'two hops'] } }, rings)
    const ring = segments(items)
    expect(ring.length).toBe(2 * 96 * 6)
    expect(Math.hypot(ring[0], ring[2])).toBeCloseTo(110)
    expect(items.find((item) => item.kind === 'labels')).toMatchObject({ labels: [{ text: 'direct', position: [0, 0, 110] }, { text: 'two hops', position: [0, 0, 220] }] })
    expect(segments(generate({ id: 'b', primitive: 'bands', generate: { axis: 'radius', values: ['1'] } }, rings)).length).toBe(96 * 6)
  })

  it('give bands a floor when the horizontal axes are left to the layout', () => {
    const outline = segments(generate({ id: 't', primitive: 'bands', generate: { axis: 'y', values: ['low', 'high'] } }, tiers))
    expect(outline.length).toBe(2 * 4 * 6)
    expect(Math.abs(outline[0])).toBeGreaterThan(0)
    expect(outline[1]).toBe(-100)
  })

  it('lay an image flat across the extent, at the y axis\'s first value or on the floor, and never on a sphere', () => {
    expect(generate({ id: 'plan', primitive: 'image', generate: { values: ['high'] } }, tiers, './assets/plan.svg')[0]).toMatchObject({ kind: 'image', url: './assets/plan.svg', centre: [0, 100, 0] })
    const flat = generate({ id: 'plan', primitive: 'image' }, { system: 'cartesian', x: { property: 'x', domain: [0, 20], range: [-100, 100] }, z: { property: 'z', domain: [0, 10], range: [-50, 50] } }, './a.png')[0]
    expect(flat).toMatchObject({ kind: 'image', centre: [0, 0, 0], size: [200, 100] })
    expect(generate({ id: 'plan', primitive: 'image' }, globe, './a.png')).toEqual([])
    expect(generate({ id: 'plan', primitive: 'image' }, tiers, undefined)).toEqual([])
  })
})

describe('mathematical ground', () => {

  const labelsOf = (items: ReferenceItem[]): Array<{ text: string, position: [number, number, number] }> => {
    const found = items.find((item) => item.kind === 'labels')
    return found?.kind === 'labels' ? found.labels : []
  }

  const line: SpaceSpec = { system: 'cartesian', x: { property: 'value', domain: [0, 20000], range: [-400, 400], constraint: 'pin' } }
  const logLine: SpaceSpec = { system: 'cartesian', x: { property: 'value', scale: 'log', domain: [1, 20000], range: [-400, 400], constraint: 'pin' } }
  const plane: SpaceSpec = {
    system: 'cartesian',
    x: { property: 'a', domain: [-10, 10], range: [-200, 200], constraint: 'pin' },
    y: { property: 'b', domain: [-5, 15], range: [-100, 300], constraint: 'pin' },
    z: { property: 'c', domain: [0, 1], range: [0, 0], constraint: 'pin' },
  }
  const clock: SpaceSpec = { system: 'polar', radius: { property: 'k', domain: [0, 1], range: [240, 240], constraint: 'pin' }, angle: { property: 'turn', domain: [0, 360], range: [0, 360], constraint: 'pin' } }
  const disc: SpaceSpec = { system: 'polar', radius: { property: 'r', domain: [0, 10], range: [0, 200], constraint: 'pin' }, angle: { property: 'turn', domain: [0, 360], range: [0, 360] } }

  it('generate ticks on a linear axis from its domain, labelled majors with marks at each', () => {
    const items = generate({ id: 'n', primitive: 'axis', generate: { axis: 'x', ticks: { step: 5000 } } }, line)
    expect(labelsOf(items).map((l) => [l.text, l.position[0]])).toEqual([['0', -400], ['5,000', -200], ['10,000', 0], ['15,000', 200], ['20,000', 400]])
    expect(segments(items).length).toBe((1 + 5) * 6)
  })

  it('generate decade ticks on a log axis, with minor marks unlabelled', () => {
    const items = generate({ id: 'n', primitive: 'axis', generate: { axis: 'x', ticks: { minor: true, format: 'words' } } }, logLine)
    expect(labelsOf(items).map((l) => l.text)).toEqual(['1', '10', '100', '1 thousand', '10 thousand'])
    expect(labelsOf(items)[3].position[0]).toBeCloseTo(-400 + 800 * 3 / Math.log10(20000), 6)
    expect(segments(items).length / 6 - 1).toBe(9 * 4 + 2)
  })

  it('read the power format on a linear axis as exponents, and listed values still win', () => {
    const exponents: SpaceSpec = { system: 'cartesian', y: { property: 'log10', domain: [0, 160], range: [-150, 250], constraint: 'pin' } }
    expect(labelsOf(generate({ id: 'p', primitive: 'axis', generate: { axis: 'y', ticks: { step: 40, format: 'power' } } }, exponents)).map((l) => l.text)).toEqual(['10⁰', '10⁴⁰', '10⁸⁰', '10¹²⁰', '10¹⁶⁰'])
    expect(labelsOf(generate({ id: 'p', primitive: 'axis', generate: { axis: 'y', values: [100], labels: ['a googol'], ticks: { step: 40 } } }, exponents)).map((l) => l.text)).toEqual(['a googol'])
  })

  it('draw an axis through the other axes\' value 0 when asked, and along their edge by default', () => {
    const through = segments(generate({ id: 'x', primitive: 'axis', generate: { axis: 'x', through: 'origin' } }, plane))
    expect([through[1], through[4]]).toEqual([0, 0])
    const edge = segments(generate({ id: 'x', primitive: 'axis', generate: { axis: 'x' } }, plane))
    expect([edge[1], edge[4]]).toEqual([-100, -100])
    const y = segments(generate({ id: 'y', primitive: 'axis', generate: { axis: 'y', through: 'origin' } }, plane))
    expect([y[0], y[3]]).toEqual([0, 0])
  })

  it('lay a cartesian grid in the plane asked for, through the origin when asked, else on the floor', () => {
    const floor = segments(generate({ id: 'g', primitive: 'grid', generate: { step: 100 } }, line))
    for (let i = 1; i < floor.length; i += 3) { expect(floor[i]).toBe(0) }
    const wall = segments(generate({ id: 'g', primitive: 'grid', generate: { step: 100, plane: 'xy', through: 'origin' } }, plane))
    for (let i = 2; i < wall.length; i += 3) { expect(wall[i]).toBe(0) }
    const xs = new Set<number>()
    for (let i = 0; i < wall.length; i += 6) { if (wall[i] === wall[i + 3]) { xs.add(wall[i]) } }
    expect(xs.has(0)).toBe(true)
  })

  it('draw a polar grid as rings at the radius axis\'s values crossed by spokes every step', () => {
    const s = segments(generate({ id: 'g', primitive: 'grid', generate: { values: [5, 10], step: 90 } }, disc))
    expect(s.length).toBe((2 * 96 + 4) * 6)
    expect(Math.hypot(s[0], s[2])).toBeCloseTo(100)
    expect(segments(generate({ id: 'g', primitive: 'grid' }, disc)).length).toBe((4 * 96 + 12) * 6)
  })

  it('draw spokes on a clock face at every step of the angle axis, labelled beyond the rim', () => {
    const items = generate({ id: 's', primitive: 'shells', generate: { axis: 'angle', step: 90, labels: ['0', 'n/4', 'n/2', '3n/4'] } }, clock)
    expect(segments(items).length).toBe(4 * 6)
    const rim = labelsOf(items)
    expect(rim.map((l) => l.text)).toEqual(['0', 'n/4', 'n/2', '3n/4'])
    expect(rim[1].position[0]).toBeCloseTo(240 * 1.08)
    expect(rim[0].position[2]).toBeCloseTo(-240 * 1.08)
    expect(segments(generate({ id: 's', primitive: 'shells', generate: { axis: 'angle', step: 1 } }, clock)).length).toBe(360 * 6)
    expect(segments(generate({ id: 'r', primitive: 'shells', generate: { values: [1] } }, clock)).length).toBe(96 * 6)
  })

  it('draw an asset\'s lines in a cartesian space as values of the axes it names, breaking where a point falls outside', () => {
    const curve = { lines: [[0, 0, 10, 10, 20, 20, 30, 30], [-10, 5, 0, 5]] }
    const s = segments(generate({ id: 'c', primitive: 'lines', asset: 'x', generate: { on: ['x', 'y'] } }, plane, curve))
    expect(s.length).toBe(2 * 6)
    expect([s[0], s[1], s[3], s[4]]).toEqual([0, 0, 200, 200])
    expect([s[6], s[7], s[9], s[10]]).toEqual([-200, 100, 0, 100])
    expect(segments(generate({ id: 'c', primitive: 'lines', asset: 'x' }, plane, curve))).toEqual(new Float32Array())
    const log = segments(generate({ id: 'c', primitive: 'lines', asset: 'x', generate: { on: ['x', 'y'] } }, logLine, { lines: [[0, 0, 10, 3, 100, 6, 1000, 9]] }))
    expect(log.length).toBe(2 * 6)
    expect(log[4]).toBe(6)
  })

  it('draw an asset\'s lines in a polar space by radius and angle', () => {
    const s = segments(generate({ id: 'c', primitive: 'lines', asset: 'x', generate: { on: ['angle', 'radius'] } }, disc, { lines: [[0, 10, 90, 10]] }))
    expect(Array.from(s).map((v) => Math.round(v) + 0)).toEqual([0, 0, -200, 200, 0, 0])
  })

  it('place labels by `at` in cartesian and polar spaces, and by longitude and latitude only on a sphere', () => {
    const asset = { labels: [{ text: 'a thousand', at: [1000, 0] as [number, number] }, { text: 'Tokyo', lon: 139.7, lat: 35.7 }] }
    expect(labelsOf(generate({ id: 'l', primitive: 'labels', asset: 'x', generate: { on: ['x', 'y'] } }, logLine, asset)).map((l) => [l.text, l.position])).toEqual([['a thousand', [-400 + 800 * 3 / Math.log10(20000), 0, 0]]])
    expect(labelsOf(generate({ id: 'l', primitive: 'labels', asset: 'x', generate: { on: ['radius', 'angle'] } }, disc, { labels: [{ text: 'east', at: [10, 90] }] }))[0].position.map((v) => Math.round(v) + 0)).toEqual([200, 0, 0])
    expect(labelsOf(generate({ id: 'l', primitive: 'labels', asset: 'x' }, globe, asset)).map((l) => l.text)).toEqual(['Tokyo'])
  })
})
