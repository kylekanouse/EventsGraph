import { describe, it, expect } from 'vitest'
import { Euler, Vector3 } from 'three'
import { aimAt, Vec3 } from '../aim'

const facing = (from: Vec3, to: Vec3): Vector3 => {
  const { pitch, yaw } = aimAt(from, to)
  return new Vector3(0, 0, -1).applyEuler(new Euler(pitch, yaw, 0, 'YXZ'))
}

describe('aimAt', () => {

  it('turns a -z camera towards the target, the way look-controls applies pitch and yaw', () => {
    const cases: Array<[Vec3, Vec3]> = [[[0, 230, 560], [0, -10, 0]], [[0, 0, 0], [10, 0, 0]], [[5, 5, 5], [-3, 9, 20]]]
    cases.forEach(([from, to]) => {
      const wanted = new Vector3(...to).sub(new Vector3(...from)).normalize()
      expect(facing(from, to).distanceTo(wanted)).toBeLessThan(1e-9)
    })
  })

  it('leaves a camera already looking down -z unturned', () => {
    const { pitch, yaw } = aimAt([0, 0, 10], [0, 0, 0])
    expect(pitch).toBeCloseTo(0, 12)
    expect(yaw).toBeCloseTo(0, 12)
  })
})
