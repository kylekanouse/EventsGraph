import { describe, expect, it } from 'vitest'
import { axisKeyOf, northBearing } from '../keys'
import { quakeViews } from '../../__tests__/quakeViews'

const [table, globe] = quakeViews()

describe('northBearing', () => {

  it('points north up the screen on a table seen from the south, and to the right once turned', () => {
    expect(northBearing(table.space, { position: [0, 300, 300], forward: [0, -0.7071, -0.7071], up: [0, 0.7071, -0.7071] })).toBeCloseTo(0)
    expect(northBearing(table.space, { position: [300, 300, 0], forward: [-0.7071, -0.7071, 0], up: [-0.7071, 0.7071, 0] })).toBeCloseTo(90)
  })

  it('follows the globe: north is up over the equator, and undefined looking down on a pole', () => {
    expect(northBearing(globe.space, { position: [0, 0, 600], forward: [0, 0, -1], up: [0, 1, 0] })).toBeCloseTo(0)
    expect(northBearing(globe.space, { position: [0, 0, 600], forward: [0, 0, -1], up: [1, 0, 0] })).toBeCloseTo(270)
    expect(northBearing(globe.space, { position: [0, 600, 0], forward: [0, -1, 0], up: [0, 0, -1] })).toBeUndefined()
  })

  it('has no north in a cartesian space', () => {
    expect(northBearing({ system: 'cartesian' }, { position: [0, 0, 1], forward: [0, 0, -1], up: [0, 1, 0] })).toBeUndefined()
  })
})

describe('axisKeyOf', () => {

  it('keys depth from the surface to the bottom of its domain, through the marked bands', () => {
    expect(axisKeyOf(table)).toEqual({ label: 'Depth', ticks: [{ label: '0 km', at: 0 }, { label: '70 km', at: 0.1 }, { label: '300 km', at: 300 / 700 }, { label: '700 km', at: 1 }] })
    expect(axisKeyOf(globe)?.ticks.map((tick) => tick.label)).toEqual(['0 km', '70 km', '300 km', '700 km'])
    expect(axisKeyOf(undefined)).toBeUndefined()
  })
})
