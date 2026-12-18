import { describe, it, expect } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import AFramePointerSource from '../AFramePointerSource'

describe('AFramePointerSource gaze', () => {

  it('casts straight ahead of the camera, where the reticle is, when the projection is offset', () => {
    const camera = new PerspectiveCamera(80, 1.6, 0.1, 1000)
    camera.position.set(10, 20, 300)
    camera.lookAt(0, 0, 0)
    camera.filmOffset = 8
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    const ray = new AFramePointerSource(() => undefined, () => camera).ray('gaze')
    expect(ray?.origin.distanceTo(new Vector3(10, 20, 300))).toBeLessThan(1e-9)
    expect(ray?.direction.distanceTo(new Vector3(-10, -20, -300).normalize())).toBeLessThan(1e-9)
  })
})
