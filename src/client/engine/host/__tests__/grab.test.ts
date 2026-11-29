import { describe, expect, it } from 'vitest'
import { Object3D, Vector3 } from 'three'
import { floorHit, grabbed } from '../grab'

const world = { position: [0, 1, -1] as [number, number, number], yaw: 0, scale: 0.01 }

const worldOf = (transform: typeof world, local: [number, number, number]): number[] => {
  const o = new Object3D()
  o.position.set(...transform.position)
  o.rotation.set(0, transform.yaw, 0)
  o.scale.setScalar(transform.scale)
  o.updateMatrixWorld()
  return o.localToWorld(new Vector3(...local)).toArray().map((v) => Number(v.toFixed(4)))
}

describe('grabbing the world', () => {

  it('moves the world with one hand', () => {
    expect(grabbed({ world, hands: [[0, 1, 0]] }, [[0.5, 1.2, 0]])).toEqual({ position: [0.5, 1.2, -1], yaw: 0, scale: 0.01 })
  })

  it('scales and turns with two hands, keeping the point between them under them', () => {
    const start = { world, hands: [[-0.2, 1, -1], [0.2, 1, -1]] as Array<[number, number, number]> }
    const after = grabbed(start, [[0, 1, -1.4], [0, 1, -0.6]])
    expect(after.scale).toBeCloseTo(0.02)
    // The local point that was between the hands is still between them.
    const between = [0, 0, 0] as [number, number, number]
    expect(worldOf(after, between)).toEqual(worldOf(world, between))
    // A point to the right of the hands' midpoint has turned with them.
    const right = worldOf(after, [20, 0, 0])
    expect(Math.abs(right[0])).toBeLessThan(0.001)
    expect(Math.abs(right[2] + 1)).toBeCloseTo(0.4)
  })

  it('stands still when the number of hands changes, and with none', () => {
    expect(grabbed({ world, hands: [[0, 0, 0]] }, [])).toBe(world)
    expect(grabbed({ world, hands: [[0, 0, 0]] }, [[1, 1, 1], [2, 2, 2]])).toBe(world)
  })
})

describe('teleport target', () => {

  it('meets the floor ahead, and nowhere when pointing up or too far', () => {
    expect(floorHit([0, 1.5, 0], [0, -0.6, -0.8])).toEqual([0, 0, -2])
    expect(floorHit([0, 1.5, 0], [0, 0.1, -1])).toBeUndefined()
    expect(floorHit([0, 1.5, 0], [0, -0.01, -1], 30)).toBeUndefined()
  })
})
