import { describe, it, expect } from 'vitest'
import { fitDistance, normalize, rigPositionFacing } from '../math'
import { addNewLinesToWords } from '../text'

describe('addNewLinesToWords', () => {
  it('returns text unchanged when word count is at or below limit', () => {
    const text = 'one two three'
    expect(addNewLinesToWords(text, 5)).toBe(text)
  })

  it('inserts newlines when word count exceeds limit', () => {
    const text = 'one two three four five six'
    const result = addNewLinesToWords(text, 3)
    expect(result).toContain('\n')
  })

  it('handles single-word text', () => {
    expect(addNewLinesToWords('hello', 3)).toBe('hello')
  })
})

// ── normalize ───────────────────────────────────────────────────────

describe('normalize', () => {
  it('scales value to 0-1 range', () => {
    expect(normalize(50, 100, 0)).toBe(0.5)
    expect(normalize(0, 100, 0)).toBe(0)
    expect(normalize(100, 100, 0)).toBe(1)
  })

  it('clamps values below min to 0', () => {
    expect(normalize(-10, 100, 0)).toBe(0)
  })

  it('clamps values above max to 1', () => {
    expect(normalize(200, 100, 0)).toBe(1)
  })

  it('handles equal min and max gracefully', () => {
    // Division by zero case — produces NaN
    const result = normalize(5, 5, 5)
    expect(result).toBeNaN()
  })
})

describe('addNewLinesToWords line breaks', () => {
  it('breaks every numWords words', () => {
    expect(addNewLinesToWords('a b c d e f g', 3)).toBe('a b c\n d e f\n g')
  })
})

describe('rigPositionFacing', () => {
  it('puts the camera the given distance in front of the point, along the way it already looks', () => {
    // The camera has flown 40 up and 10 right of the rig's origin and looks along -x.
    const rig = { x: 0, y: 0, z: 300 }, camera = { x: 10, y: 40, z: 300 }, forward = { x: -1, y: 0, z: 0 }
    const point = { x: 100, y: 200, z: -50 }
    const moved = rigPositionFacing(rig, camera, forward, point, 50)
    const cameraAfter = { x: moved.x + camera.x - rig.x, y: moved.y + camera.y - rig.y, z: moved.z + camera.z - rig.z }
    expect(cameraAfter).toEqual({ x: 150, y: 200, z: -50 })
  })
})

describe('fitDistance', () => {
  it('puts a sphere\'s edge on the edge of the view, with a margin', () => {
    expect(fitDistance(100, 60, 1)).toBeCloseTo(200)
    expect(fitDistance(100, 60)).toBeCloseTo(220)
  })
})
