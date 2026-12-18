import { describe, it, expect } from 'vitest'
import { PerspectiveCamera, Vector3 } from 'three'
import { between, filmOffsetFor, visibleCover } from '../lens'

// Where the point straight ahead of the camera lands on the canvas, in CSS pixels from its left edge.
const centreOnCanvas = (width: number, height: number, covered: { left: number, right: number }): number => {
  const camera = new PerspectiveCamera(80, width / height, 0.1, 1000)
  camera.filmOffset = filmOffsetFor(covered, { width, height }, camera)
  camera.updateProjectionMatrix()
  const ndc = new Vector3(0, 0, -10).project(camera)
  return (ndc.x + 1) / 2 * width
}

describe('filmOffsetFor', () => {

  it('centres the camera on the part of the canvas the panels leave uncovered', () => {
    expect(centreOnCanvas(1600, 913, { left: 365, right: 340 })).toBeCloseTo(812.5, 6)
    expect(centreOnCanvas(1600, 913, { left: 0, right: 340 })).toBeCloseTo(630, 6)
    expect(centreOnCanvas(1600, 913, { left: 0, right: 0 })).toBeCloseTo(800, 6)
  })

  it('works on a portrait canvas, where three.js narrows the film', () => {
    expect(centreOnCanvas(600, 900, { left: 100, right: 0 })).toBeCloseTo(350, 6)
  })

  it('centres on the whole canvas when the panels would leave too little of it', () => {
    expect(filmOffsetFor({ left: 300, right: 250 }, { width: 600, height: 900 }, { fov: 80, zoom: 1, filmGauge: 35 })).toBe(0)
    expect(filmOffsetFor({ left: 10, right: 0 }, { width: 0, height: 0 }, { fov: 80, zoom: 1, filmGauge: 35 })).toBe(0)
  })
})

describe('visibleCover', () => {

  it('keeps what the panels cover, and nothing when they would leave less than a quarter of the canvas', () => {
    expect(visibleCover({ left: 365, right: -20 }, { width: 1600, height: 900 })).toEqual({ left: 365, right: 0 })
    expect(visibleCover({ left: 700, right: 550 }, { width: 1600, height: 900 })).toEqual({ left: 0, right: 0 })
  })
})

describe('between', () => {

  const from = { position: [0, 0, 300] as [number, number, number], target: [0, 0, 0] as [number, number, number] }
  const to = { position: [100, 50, 500] as [number, number, number], target: [10, 0, 0] as [number, number, number] }

  it('starts at one pose, ends at the other, and passes the middle halfway', () => {
    expect(between(from, to, 0)).toEqual(from)
    expect(between(from, to, 1)).toEqual(to)
    expect(between(from, to, 0.5).position).toEqual([50, 25, 400])
    expect(between(from, to, 2)).toEqual(to)
  })

  it('eases in, moving less than its share of the way at first', () => {
    expect(between(from, to, 0.1).position[0]).toBeLessThan(10)
  })
})
