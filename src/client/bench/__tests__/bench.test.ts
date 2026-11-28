import { describe, it, expect } from 'vitest'
import { createActivityPicker, createDelta, createFixture, createRandom, parseBenchParams } from '../fixtures'
import { percentile, summarizeFrames } from '../stats'

const linkKey = (s: string, t: string): string => s < t ? s + '|' + t : t + '|' + s

describe('createRandom', () => {
  it('is deterministic for a seed and stays in [0, 1)', () => {
    const a = createRandom(42), b = createRandom(42)
    for (let i = 0; i < 1000; i++) {
      const x = a()
      expect(x).toBe(b())
      expect(x).toBeGreaterThanOrEqual(0)
      expect(x).toBeLessThan(1)
    }
  })
})

describe.each(['scalefree', 'clustered'] as const)('createFixture(%s)', (kind) => {

  const graph = createFixture(kind, 5000, 7)
  const ids = new Set(graph.nodes.map(n => n.id))

  it('creates the requested node count with unique ids', () => {
    expect(graph.nodes.length).toBe(5000)
    expect(ids.size).toBe(5000)
  })

  it('creates links only between existing, distinct nodes, without duplicates', () => {
    const seen = new Set<string>()
    graph.links.forEach(l => {
      expect(ids.has(l.source)).toBe(true)
      expect(ids.has(l.target)).toBe(true)
      expect(l.source).not.toBe(l.target)
      const key = linkKey(l.source, l.target)
      expect(seen.has(key)).toBe(false)
      seen.add(key)
    })
  })

  it('averages roughly 1.5 links per node', () => {
    const ratio = graph.links.length / graph.nodes.length
    expect(ratio).toBeGreaterThan(1.2)
    expect(ratio).toBeLessThan(1.7)
  })

  it('is deterministic for a seed', () => {
    expect(createFixture(kind, 5000, 7)).toEqual(graph)
    expect(createFixture(kind, 5000, 8)).not.toEqual(graph)
  })
})

describe('createDelta', () => {
  it('adds new nodes, each linked to an existing node', () => {
    const base = createFixture('scalefree', 500, 1)
    const baseIds = new Set(base.nodes.map(n => n.id))
    const delta = createDelta(base, 100, 1)

    expect(delta.nodes.length).toBe(100)
    delta.nodes.forEach(n => expect(baseIds.has(n.id)).toBe(false))
    delta.links.forEach(l => expect(baseIds.has(l.target)).toBe(true))
  })
})

describe('createActivityPicker', () => {
  it('picks activities on existing links', () => {
    const graph = createFixture('clustered', 300, 3)
    const keys = new Set(graph.links.map(l => l.source + '>' + l.target))
    const pick = createActivityPicker(graph, 3)
    for (let i = 0; i < 100; i++) {
      const a = pick()
      expect(a).toBeDefined()
      expect(keys.has(a!.source + '>' + a!.target)).toBe(true)
    }
  })

  it('returns undefined when there are no links', () => {
    expect(createActivityPicker({ nodes: [], links: [] }, 1)()).toBeUndefined()
  })
})

describe('parseBenchParams', () => {
  it('returns undefined without a bench parameter', () => {
    expect(parseBenchParams('?nodes=10')).toBeUndefined()
  })

  it('applies defaults', () => {
    expect(parseBenchParams('?bench')).toEqual({
      kind: 'scalefree', nodes: 1000, seed: 1, rate: 100, seconds: 10, delta: 100, renderer: 'legacy',
    })
  })

  it('reads and clamps values', () => {
    const p = parseBenchParams('?bench=clustered&nodes=999999999&rate=-5&seconds=abc&seed=9&renderer=engine')!
    expect(p.kind).toBe('clustered')
    expect(p.nodes).toBe(200000)
    expect(p.rate).toBe(0)
    expect(p.seconds).toBe(10)
    expect(p.seed).toBe(9)
    expect(p.renderer).toBe('engine')
  })
})

describe('stats', () => {
  it('computes nearest-rank percentiles', () => {
    const sorted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
    expect(percentile(sorted, 50)).toBe(5)
    expect(percentile(sorted, 95)).toBe(10)
    expect(percentile([], 95)).toBe(0)
  })

  it('summarizes frame times', () => {
    const s = summarizeFrames(Array(60).fill(1000 / 60))
    expect(s.frames).toBe(60)
    expect(s.seconds).toBe(1)
    expect(s.fps).toBe(60)
    expect(s.p95Ms).toBeCloseTo(16.67, 1)
  })

  it('handles no frames', () => {
    expect(summarizeFrames([])).toEqual({ frames: 0, seconds: 0, fps: 0, p50Ms: 0, p95Ms: 0, maxMs: 0 })
  })
})
