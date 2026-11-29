import { describe, expect, it } from 'vitest'
import { CompleteView, SpaceSpec } from '../../../../contract'
import { desktopHome, extentOf, headsetTransform, pinsAxes, place } from '../systems'

const rings: SpaceSpec = { system: 'polar', radius: { property: 'hops', scale: 'ordinal', order: ['0', '1', '2'], range: [0, 220], constraint: 'pin' } }

describe('a polar space', () => {

  it('pins the centre, and holds a ring by a strong pull with the angle left to the layout', () => {
    expect(place(rings, { hops: 0 })).toEqual({ constrain: { x: 0, y: 0, z: -0 } })
    expect(place(rings, { hops: 1 })).toEqual({ constrain: { y: 0 }, pull: { radius: 110, strength: 1 } })
    expect(place(rings, { hops: 3 })).toBeUndefined()
    expect(place({ ...rings, radius: { ...rings.radius, constraint: 'pull' } }, { hops: 2 })?.pull).toEqual({ radius: 220, strength: 0.15 })
  })

  it('pins a node outright when an angle is mapped, and lifts it by a height axis', () => {
    const angled: SpaceSpec = { ...rings, angle: { property: 'bearing', domain: [0, 360], range: [0, 360] }, height: { property: 'level', domain: [0, 1], range: [0, 50] } }
    const at = place(angled, { hops: 1, bearing: 90, level: 1 })?.constrain
    expect(at?.x).toBeCloseTo(110)
    expect(at?.y).toBe(50)
    expect(at?.z).toBeCloseTo(0)
  })

  it('turns centring off, spans its outer ring, and is seen from above like a table', () => {
    expect(pinsAxes(rings)).toBe(true)
    expect(extentOf(rings).half).toEqual([220, 0, 220])
    const view: CompleteView = { id: 'rings', label: 'Rings', space: rings, scale: { metres: 1.2 } }
    const home = desktopHome(view)
    expect(home.target).toEqual([0, 0, 0])
    expect(home.position[1]).toBeGreaterThan(0)
    expect(home.position[2]).toBeGreaterThan(0)
    expect(2 * 220 * headsetTransform(view).scale).toBeCloseTo(1.2)
  })
})

describe('a flat cartesian space', () => {
  it('is seen from above, like a table, when much wider than it is tall', () => {
    const floor: CompleteView = { id: 'floor', label: 'Floor', space: { system: 'cartesian', x: { property: 'x', domain: [0, 40], range: [-200, 200] }, y: { property: 'level', domain: [0, 1], range: [0, 40] }, z: { property: 'z', domain: [0, 20], range: [-100, 100] } } }
    const tall: CompleteView = { id: 'tall', label: 'Tall', space: { system: 'cartesian', y: { property: 'tier', scale: 'ordinal', order: ['a', 'b'], range: [-120, 120] } } }
    expect(desktopHome(floor).position[1]).toBeGreaterThan(desktopHome(floor).target[1] + 100)
    expect(desktopHome(tall).position[1]).toBe(desktopHome(tall).target[1])
  })
})
