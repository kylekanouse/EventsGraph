import { describe, it, expect } from 'vitest'
import LayoutSession from '../LayoutSession'
import { DEFAULT_LAYOUT_PARAMS } from '../layoutProtocol'
import { placeNodes } from '../placement'

const run = (session: LayoutSession, max: number = 2000): number => {
  let ticks = 0
  while (session.running && ticks < max) { session.tick(); ticks++ }
  return ticks
}

describe('LayoutSession', () => {

  it('separates linked nodes towards the link distance and stops', () => {
    const session = new LayoutSession(DEFAULT_LAYOUT_PARAMS)
    session.apply({
      addNodes: [{ slot: 0, x: 0, y: 0, z: 0 }, { slot: 1, x: 1, y: 0, z: 0 }],
      addLinks: [{ slot: 0, source: 0, target: 1 }],
      alpha: 1,
    })

    run(session)

    const [a, b] = [session.position(0)!, session.position(1)!]
    const distance = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])
    expect(session.running).toBe(false)
    expect(distance).toBeGreaterThan(15)
    expect(distance).toBeLessThan(60)
  })

  it('nudges instead of restarting, so settled nodes move less than a restart would move them', () => {

    const displacementAfterLeaf = (alpha: number): number => {
      const session = new LayoutSession(DEFAULT_LAYOUT_PARAMS)
      const nodes = Array.from({ length: 30 }, (_, i) => ({ slot: i, x: Math.cos(i) * 50, y: Math.sin(i) * 50, z: i }))
      session.apply({ addNodes: nodes, addLinks: nodes.slice(1).map((n, i) => ({ slot: i, source: n.slot, target: (i * 7) % (n.slot) })), alpha: 1 })
      run(session)

      const before = nodes.map((n) => session.position(n.slot)!)
      const leaf = before[0]
      session.apply({ addNodes: [{ slot: 30, x: leaf[0] + 3, y: leaf[1], z: leaf[2] }], addLinks: [{ slot: 29, source: 30, target: 0 }], alpha })
      run(session)

      return before.reduce((sum, p, i) => {
        const q = session.position(i)!
        return sum + Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2])
      }, 0) / before.length
    }

    expect(displacementAfterLeaf(0.3)).toBeLessThan(displacementAfterLeaf(1))
  })

  it('holds a pinned node where it was pinned', () => {
    const session = new LayoutSession(DEFAULT_LAYOUT_PARAMS)
    session.apply({
      addNodes: [{ slot: 0, x: 0, y: 0, z: 0 }, { slot: 1, x: 2, y: 0, z: 0 }, { slot: 2, x: 0, y: 2, z: 0 }],
      addLinks: [{ slot: 0, source: 0, target: 1 }, { slot: 1, source: 0, target: 2 }],
      alpha: 1,
    })
    session.pin(0, 5, 6, 7)

    run(session)

    expect(session.position(0)).toEqual([5, 6, 7])

    session.unpin(0)
    session.nudge(1)
    run(session)
    expect(session.position(0)).not.toEqual([5, 6, 7])
  })

  it('drops removed nodes and their links from the simulation', () => {
    const session = new LayoutSession(DEFAULT_LAYOUT_PARAMS)
    session.apply({ addNodes: [{ slot: 0, x: 0, y: 0, z: 0 }, { slot: 1, x: 1, y: 0, z: 0 }], addLinks: [{ slot: 0, source: 0, target: 1 }], alpha: 1 })
    session.apply({ removeLinks: [0], removeNodes: [1] })

    expect(session.nodeCount).toBe(1)
    expect(session.position(1)).toBeUndefined()
  })
})

describe('placeNodes', () => {

  it('starts a node at the centroid of its placed neighbours, and unlinked ones on a spiral off the origin', () => {
    const positions = new Float32Array(30)
    positions.set([100, 0, 0], 0)
    positions.set([0, 100, 0], 3)

    const out = placeNodes({
      slots: [2, 3, 4],
      positions,
      isPlaced: (slot) => slot < 2,
      neighbours: (slot) => (slot === 2) ? [0, 1] : (slot === 3) ? [2] : [],
      random: () => 0.5,
    })

    expect(out[0]).toEqual([50, 50, 0])
    expect(out[1]).toEqual([50, 50, 0])
    expect(Math.hypot(...out[2])).toBeGreaterThan(1)
  })
})
