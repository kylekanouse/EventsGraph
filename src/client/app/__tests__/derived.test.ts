import { describe, expect, it } from 'vitest'
import { convexHull, derivedGeometry } from '../derived'
import type { LayerSpec } from '../../viewmodel/Layers'
import { SPHERE_RADIUS } from '../space/systems'
import { quakeViews } from './quakeViews'

const [table, globe] = quakeViews()
const drops = table.layers?.find((layer) => layer.derive === 'dropLine') as LayerSpec
const quake = (depthKm: number, lens: string = 'both') => ({ kind: 'Quake', attrs: { lat: 0, lon: 150, depthKm, lens } })

describe('derivedGeometry', () => {

  it('drops a line from the table\'s surface straight down to each drawn quake', () => {
    const items = derivedGeometry(table.space, [{ ...drops, opacity: 1 }], [quake(350), quake(10, 'emsc'), { kind: 'Region', attrs: { lat: 0, lon: 150 } }], (node) => node.attrs?.lens !== 'emsc')
    expect(items).toHaveLength(1)
    const segments = items[0].kind === 'lines' ? Array.from(items[0].segments) : []
    expect(segments.map((v) => Math.round(v) + 0)).toEqual([0, 0, 0, 0, Math.round(-0.2 * SPHERE_RADIUS), 0])
  })

  it('fades drop lines on the far side of a globe, scales their opacity, and draws nothing with no layer', () => {
    const [item] = derivedGeometry(globe.space, [{ ...drops, opacity: 0.5 }], [quake(350)], () => true)
    expect(item.kind === 'lines' && [item.facing, item.opacity]).toEqual([[0, 0, 0], 0.45 * 0.5])
    expect(derivedGeometry(globe.space, [], [quake(350)], () => true)).toEqual([])
    expect(derivedGeometry({ system: 'cartesian' }, [{ ...drops, opacity: 1 }], [quake(350)], () => true)).toEqual([])
  })
})

describe('hulls', () => {

  const hull = { id: 'teams', label: 'Teams', select: { type: 'service' }, band: 'derived', derive: 'hull', group: 'team', opacity: 1 } as LayerSpec & { opacity: number }
  const at: Record<string, [number, number, number]> = { a: [0, 10, 0], b: [40, 10, 0], c: [0, 10, 40], d: [100, 0, 100] }
  const position = (id: string) => at[id]
  const service = (id: string, team: string) => ({ id, kind: 'service', attrs: { team } })

  it('outline each group of two or more where its nodes are now, with its name, at their mean height', () => {
    const items = derivedGeometry({ system: 'cartesian' }, [hull], [service('a', 'pay'), service('b', 'pay'), service('c', 'pay'), service('d', 'id')], () => true, position)
    expect(items.map((item) => item.id)).toEqual(['teams:pay', 'teams:pay:label'])
    const lines = items[0]
    if (lines.kind !== 'lines') { throw new Error('lines expected') }
    const xs = [...lines.segments].filter((_v, i) => i % 3 === 0), ys = [...lines.segments].filter((_v, i) => i % 3 === 1)
    expect(Math.min(...xs)).toBeLessThan(0)
    expect(Math.max(...xs)).toBeGreaterThan(40)
    expect(new Set(ys)).toEqual(new Set([10]))
    expect(items[1]).toMatchObject({ kind: 'labels', labels: [{ text: 'pay' }] })
  })

  it('leave out nodes that are not drawn or have no position', () => {
    expect(derivedGeometry({ system: 'cartesian' }, [hull], [service('a', 'pay'), service('b', 'pay')], (node) => node.id !== 'b', position)).toEqual([])
    expect(derivedGeometry({ system: 'cartesian' }, [hull], [service('a', 'pay'), service('x', 'pay')], () => true, position)).toEqual([])
  })

  it('finds the convex hull of points', () => {
    expect(convexHull([[0, 0], [2, 0], [1, 1], [2, 2], [0, 2]]).sort()).toEqual([[0, 0], [0, 2], [2, 0], [2, 2]])
  })
})
