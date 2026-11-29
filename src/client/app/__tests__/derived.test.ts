import { describe, expect, it } from 'vitest'
import { derivedGeometry } from '../derived'
import type { LayerSpec } from '../../viewmodel/Layers'
import { SPHERE_RADIUS } from '../space/systems'
import { viewsFor } from '../views'

const [table, globe] = viewsFor('quakes', 'live')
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
