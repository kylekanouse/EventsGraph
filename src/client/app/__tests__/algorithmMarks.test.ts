import { describe, expect, it } from 'vitest'
import AlgorithmMarks, { MarkPlace } from '../algorithmMarks'

const PLACES: Record<string, MarkPlace> = { a: { at: [0, 0, 0], radius: 1 }, b: { at: [10, 0, 0], radius: 2 }, c: { at: [10, 10, 0], radius: 1 } }

describe('what a graph algorithm has marked', () => {

  it('holds the edges it went along and the nodes they join, plus nodes reached on their own, until cleared', () => {
    const marks = new AlgorithmMarks()
    expect(marks.empty).toBe(true)
    marks.add({ node: 'a' })
    marks.add({ edge: { source: 'a', target: 'b' }, node: 'b' })
    const { edges, crosses } = marks.geometry((id) => PLACES[id])
    expect([...edges]).toEqual([0, 0, 0, 10, 0, 0])
    expect(crosses).toHaveLength(2 * 18)
    marks.clear()
    expect(marks.empty).toBe(true)
    expect(marks.geometry((id) => PLACES[id]).edges).toHaveLength(0)
  })

  it('follows the nodes to where they are now, crossing each with arms longer than its body, and skips the absent', () => {
    const marks = new AlgorithmMarks()
    marks.add({ edge: { source: 'b', target: 'gone' } })
    marks.add({ node: 'c' })
    expect(marks.geometry((id) => PLACES[id]).edges).toHaveLength(0)
    const moved = marks.geometry((id) => id === 'b' ? { at: [5, 5, 5], radius: 2 } : PLACES[id])
    ;[5 - 3.6, 5, 5, 5 + 3.6, 5, 5].forEach((value, i) => expect(moved.crosses[i]).toBeCloseTo(value, 5))
    expect(moved.crosses).toHaveLength(2 * 18)
  })
})
