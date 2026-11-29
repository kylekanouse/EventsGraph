import { describe, it, expect } from 'vitest'
import ActivityLayer from '../ActivityLayer'

const positions = new Float32Array([0, 0, 0, 100, 0, 0, 0, 50, 0])

const instance = (layer: ActivityLayer, i: number) => {
  const m = layer.mesh.instanceMatrix.array as Float32Array
  return { scale: m[i * 16], x: m[i * 16 + 12], y: m[i * 16 + 13] }
}

describe('ActivityLayer', () => {

  it('moves a particle from source to target over its duration, then retires it', () => {
    const layer = new ActivityLayer(8, 1000)
    layer.emit({ source: 0, target: 1, color: [1, 0, 0] }, 0)

    layer.sync(positions, 500)
    expect(instance(layer, 0).x).toBeCloseTo(50)
    expect(layer.counts.inFlight).toBe(1)

    layer.sync(positions, 1000)
    expect(instance(layer, 0).scale).toBe(0)
    expect(layer.counts).toEqual({ inFlight: 0, retired: 1, dropped: 0 })
  })

  it('grows a pulse in place on its node', () => {
    const layer = new ActivityLayer(8, 1000)
    layer.emit({ source: 2, color: [0, 1, 0], radius: 4 }, 0)

    layer.sync(positions, 0)
    const start = instance(layer, 0)
    layer.sync(positions, 600)
    const later = instance(layer, 0)

    expect(later.y).toBe(50)
    expect(later.scale).toBeGreaterThan(start.scale)
  })

  it('drops the oldest activity when the pool is full, and counts it', () => {
    const layer = new ActivityLayer(2, 1000)
    layer.emit({ source: 0, target: 1, color: [1, 1, 1] }, 0)
    layer.emit({ source: 1, target: 0, color: [1, 1, 1] }, 1)
    layer.emit({ source: 0, target: 2, color: [1, 1, 1] }, 2)

    expect(layer.counts).toEqual({ inFlight: 2, retired: 0, dropped: 1 })
    expect(layer.mesh.instanceMatrix.count).toBe(2)
  })

  it('ends activities on removed nodes straight away', () => {
    const layer = new ActivityLayer(8, 1000)
    layer.emit({ source: 0, target: 1, color: [1, 1, 1] }, 0)
    layer.emit({ source: 2, color: [1, 1, 1] }, 0)

    layer.retireNodes([1])

    expect(layer.counts.inFlight).toBe(1)
    expect(layer.counts.retired).toBe(1)
  })

  it('draws each activity in its own shape, in the one instanced draw', () => {
    const layer = new ActivityLayer(8, 1000)
    layer.emit({ source: 0, target: 1, color: [1, 0, 0], shape: 'diamond' }, 0)
    layer.emit({ source: 0, target: 1, color: [1, 0, 0] }, 0)
    expect([layer.shapeAt(0), layer.shapeAt(1)]).toEqual([1, 0])
  })
})
