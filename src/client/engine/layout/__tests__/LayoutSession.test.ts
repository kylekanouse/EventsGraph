import { describe, it, expect } from 'vitest'
import LayoutSession from '../LayoutSession'
import { DEFAULT_LAYOUT_PARAMS } from '../layoutProtocol'
import { placeNodes } from '../placement'
import { seeded } from '../seeded'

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
    session.constrain(0, { x: 5, y: 6, z: 7 })

    run(session)

    expect(session.position(0)).toEqual([5, 6, 7])

    session.constrain(0, {})
    session.nudge(1)
    run(session)
    expect(session.position(0)).not.toEqual([5, 6, 7])
  })

  it('keeps nodes in order on a constrained axis while the free axes stay under the forces', () => {
    const session = new LayoutSession(DEFAULT_LAYOUT_PARAMS)
    const nodes = Array.from({ length: 12 }, (_, i) => ({ slot: i, x: Math.random() * 10, y: 0, z: 0 }))
    session.apply({ addNodes: nodes, addLinks: nodes.slice(1).map((n, i) => ({ slot: i, source: n.slot, target: 0 })), alpha: 1 })
    session.setForces({ center: false })
    nodes.forEach((n) => session.constrain(n.slot, { x: n.slot * 20 }))
    run(session)

    const at = nodes.map((n) => session.position(n.slot)!)
    expect(at.map((p) => p[0])).toEqual(nodes.map((n) => n.slot * 20))
    expect(new Set(at.map((p) => Math.round(p[1]))).size).toBeGreaterThan(1)
    expect(new Set(at.map((p) => Math.round(p[2]))).size).toBeGreaterThan(1)
  })

  it('draws a node towards a pull target on one axis and towards a radius', () => {
    const session = new LayoutSession({ ...DEFAULT_LAYOUT_PARAMS, cooldownTicks: 600 })
    session.apply({ addNodes: [{ slot: 0, x: 0, y: 0, z: 0 }, { slot: 1, x: 1, y: 1, z: 1 }], alpha: 1 })
    session.setForces({ center: false })
    session.pull(0, { y: 100, strength: 0.5 })
    session.pull(1, { radius: 200, strength: 0.5 })
    session.nudge(1)
    run(session)
    expect(session.position(0)![1]).toBeGreaterThan(80)
    expect(Math.hypot(...session.position(1)!)).toBeGreaterThan(150)
  })

  it('stops after one tick when every node is pinned on all three axes, with each node at its constraint', () => {
    const session = new LayoutSession(DEFAULT_LAYOUT_PARAMS)
    const nodes = Array.from({ length: 20 }, (_, i) => ({ slot: i, x: i, y: 0, z: 0 }))
    session.apply({ addNodes: nodes, addLinks: nodes.slice(1).map((n, i) => ({ slot: i, source: n.slot, target: 0 })), alpha: 1 })
    nodes.forEach((n) => session.constrain(n.slot, { x: n.slot * 10, y: -n.slot, z: 3 }))

    expect(run(session)).toBe(1)
    nodes.forEach((n) => expect(session.position(n.slot)).toEqual([n.slot * 10, -n.slot, 3]))
  })

  it('moves a node to a new constraint over its travel time, eased, and keeps running until it arrives', () => {
    let now = 0
    const session = new LayoutSession(DEFAULT_LAYOUT_PARAMS, () => now)
    const nodes = Array.from({ length: 3 }, (_, i) => ({ slot: i, x: 0, y: 0, z: 0 }))
    session.apply({ addNodes: nodes, alpha: 1 })
    nodes.forEach((n) => session.constrain(n.slot, { x: 0, y: 0, z: 0 }))
    run(session)
    session.constrain(0, { x: 100, y: 0, z: 0 }, 900)
    expect(session.running).toBe(true)
    session.tick()
    expect(session.position(0)![0]).toBeLessThan(1)
    now = 450
    session.tick()
    expect(session.position(0)![0]).toBeCloseTo(50, 0)
    now = 900
    expect(session.tick()).toBe(true)
    expect(session.position(0)![0]).toBeCloseTo(100, 6)
    expect(session.travelling).toBe(false)
    expect(run(session)).toBeLessThanOrEqual(1)
    session.constrain(1, { x: 40, y: 0, z: 0 })
    expect(session.position(1)![0]).toBe(40)
  })

  it('runs as before when one axis is left free', () => {
    const session = new LayoutSession(DEFAULT_LAYOUT_PARAMS)
    const nodes = Array.from({ length: 20 }, (_, i) => ({ slot: i, x: i, y: 0, z: 0 }))
    session.apply({ addNodes: nodes, addLinks: nodes.slice(1).map((n, i) => ({ slot: i, source: n.slot, target: 0 })), alpha: 1 })
    nodes.forEach((n) => session.constrain(n.slot, { x: n.slot * 10, y: -n.slot }))

    expect(run(session)).toBeGreaterThan(50)
    nodes.forEach((n) => expect(session.position(n.slot)!.slice(0, 2)).toEqual([n.slot * 10, -n.slot]))
  })

  it('resumes a run cut short by pinning once a node is freed, and counts nodes added and removed', () => {
    const session = new LayoutSession(DEFAULT_LAYOUT_PARAMS)
    const nodes = Array.from({ length: 10 }, (_, i) => ({ slot: i, x: i, y: i, z: 0 }))
    session.apply({ addNodes: nodes, addLinks: nodes.slice(1).map((n, i) => ({ slot: i, source: n.slot, target: 0 })), alpha: 1 })
    nodes.forEach((n) => session.constrain(n.slot, { x: n.slot, y: 0, z: 0 }))
    expect(run(session)).toBe(1)

    session.constrain(4, {})
    expect(session.running).toBe(true)
    expect(run(session)).toBeGreaterThan(50)

    session.constrain(4, { x: 4, y: 0, z: 0 })
    session.apply({ addNodes: [{ slot: 10, x: 0, y: 0, z: 0 }], addLinks: [{ slot: 9, source: 10, target: 0 }], alpha: 1 })
    expect(run(session)).toBeGreaterThan(1)
    session.apply({ removeLinks: [9], removeNodes: [10] })
    session.nudge(1)
    expect(run(session)).toBe(1)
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
      randomFor: () => () => 0.5,
    })

    expect(out[0]).toEqual([50, 50, 0])
    expect(out[1]).toEqual([50, 50, 0])
    expect(Math.hypot(...out[2])).toBeGreaterThan(1)
  })

  it('jitters each node from its own seed, so the same input places the same way and a node does not depend on its siblings', () => {
    const positions = new Float32Array(30)
    positions.set([10, 20, 30], 0)
    const place = (slots: number[], seed: string) => placeNodes({
      slots,
      positions,
      isPlaced: (slot) => slot === 0,
      neighbours: () => [0],
      randomFor: (slot) => seeded(`${seed}\u0000n${slot}`),
    })

    const first = place([1, 2, 3], 'ctx')

    expect(place([1, 2, 3], 'ctx')).toEqual(first)
    expect(place([3], 'ctx')[0]).toEqual(first[2])
    expect(place([1, 2, 3], 'other')).not.toEqual(first)
    first.forEach((p) => p.forEach((v, axis) => expect(Math.abs(v - [10, 20, 30][axis])).toBeLessThanOrEqual(5)))
  })
})

describe('seeded', () => {

  it('gives the same sequence for the same key, a different one for another, all in [0, 1)', () => {
    const draw = (key: string) => { const r = seeded(key); return Array.from({ length: 50 }, () => r()) }

    expect(draw('a\u0000n1')).toEqual(draw('a\u0000n1'))
    expect(draw('a\u0000n1')).not.toEqual(draw('a\u0000n2'))
    draw('x').forEach((v) => { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1) })
  })
})

describe('LayoutSession forces and local nudges', () => {

  const chain = (session: LayoutSession, count: number) => {
    const nodes = Array.from({ length: count }, (_, i) => ({ slot: i, x: i * 30, y: (i % 3) * 5, z: 0 }))
    session.apply({ addNodes: nodes, addLinks: nodes.slice(1).map((n, i) => ({ slot: i, source: i, target: n.slot })), alpha: 1 })
    run(session)
  }

  const gap = (session: LayoutSession, a: number, b: number): number => {
    const p = session.position(a)!, q = session.position(b)!
    return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2])
  }

  it('uses a per-link distance', () => {
    const session = new LayoutSession(DEFAULT_LAYOUT_PARAMS)
    session.apply({
      addNodes: [{ slot: 0, x: 0, y: 0, z: 0 }, { slot: 1, x: 5, y: 0, z: 0 }, { slot: 2, x: 0, y: 5, z: 0 }],
      addLinks: [{ slot: 0, source: 0, target: 1, distance: 120 }, { slot: 1, source: 0, target: 2 }],
      alpha: 1,
    })
    run(session)

    expect(gap(session, 0, 1)).toBeGreaterThan(gap(session, 0, 2) * 2)
  })

  it('applies a changed charge to a node already in the layout', () => {
    const plain = new LayoutSession(DEFAULT_LAYOUT_PARAMS)
    const strong = new LayoutSession(DEFAULT_LAYOUT_PARAMS)
    chain(plain, 4)
    chain(strong, 4)

    strong.apply({ updateNodes: [{ slot: 1, charge: -600 }], alpha: 1 })
    plain.nudge(1)
    run(plain)
    run(strong)

    expect(gap(strong, 0, 1)).toBeGreaterThan(gap(plain, 0, 1))
  })

  it('moves only the nodes near a change on a local nudge, and frees them all after', () => {
    const session = new LayoutSession({ ...DEFAULT_LAYOUT_PARAMS, localHops: 2 })
    chain(session, 12)

    const far = session.position(0)!.slice()
    const leaf = session.position(11)!
    session.apply({ addNodes: [{ slot: 12, x: leaf[0] + 3, y: leaf[1], z: leaf[2] }], addLinks: [{ slot: 11, source: 11, target: 12 }], alpha: 0.3, scope: 'local' })

    const near = session.position(11)!.slice()
    run(session)

    expect(session.position(0)).toEqual(far)
    expect(session.position(11)).not.toEqual(near)

    session.nudge(1)
    run(session)
    expect(session.position(0)).not.toEqual(far)
  })

  it('keeps a user pin through a local nudge and after it', () => {
    const session = new LayoutSession(DEFAULT_LAYOUT_PARAMS)
    chain(session, 6)
    session.constrain(5, { x: 1, y: 2, z: 3 })

    session.apply({ addNodes: [{ slot: 6, x: 0, y: 0, z: 0 }], addLinks: [{ slot: 5, source: 5, target: 6 }], alpha: 0.3, scope: 'local' })
    run(session)

    expect(session.position(5)).toEqual([1, 2, 3])
  })
})
