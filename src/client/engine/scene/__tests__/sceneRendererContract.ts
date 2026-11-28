import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { Ray, Vector3 } from 'three'
import { SceneEvent, SceneRenderer, SceneSnapshot, linkKey } from '../SceneRenderer'

export interface SceneRendererHarness {
  create(): SceneRenderer
  // Resolves once events for already-applied data have fired and positions exist.
  settle(renderer: SceneRenderer): Promise<void>
}

const snapshot = (): SceneSnapshot => ({
  nodes: [
    { id: 'a', label: 'A', kind: 'service', desc: 'node a', url: 'https://example.com/a', val: 2 },
    { id: 'b', label: 'B', kind: 'user' },
    { id: 'c', label: 'C', kind: 'service' },
  ],
  links: [
    { source: 'a', target: 'b', label: 'a to b' },
    { source: 'b', target: 'c' },
  ],
})

const rayAt = (point: Vector3): Ray => new Ray(point.clone().add(new Vector3(0, 0, 500)), new Vector3(0, 0, -1))

// A ray that reaches the node before any other: of a few directions, the first with no other node between the
// ray's origin and the target.
const rayToward = (renderer: SceneRenderer, id: string): Ray => {
  const target = renderer.node(id)?.position() as Vector3,
        others = [...renderer.nodes()].filter((n) => n.id !== id).map((n) => ({ p: n.position() as Vector3, r: n.radius() })),
        centroid = others.reduce((sum, o) => sum.add(o.p), new Vector3()).divideScalar(Math.max(1, others.length)),
        away = target.clone().sub(centroid),
        candidates = [away, new Vector3(0, 0, 1), new Vector3(0, 0, -1), new Vector3(1, 0, 0), new Vector3(-1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, -1, 0)]
          .filter((d) => d.lengthSq() > 1e-6).map((d) => d.clone().normalize())

  const clear = (d: Vector3): boolean => others.every(({ p, r }) => {
    const v = p.clone().sub(target), along = v.dot(d)
    return along <= 0 || v.sub(d.clone().multiplyScalar(along)).length() > r + 1
  })

  const d = candidates.find(clear) || candidates[0]
  return new Ray(target.clone().addScaledVector(d, 500), d.clone().negate())
}

// Every SceneRenderer adapter must pass this suite.
export const describeSceneRendererContract = (name: string, harness: SceneRendererHarness): void => {

  describe(`SceneRenderer contract: ${name}`, () => {

    let renderer: SceneRenderer

    beforeEach(() => { renderer = harness.create() })

    afterEach(() => { renderer.dispose() })

    it('exposes nodes from a snapshot by id', async () => {
      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      expect(renderer.size).toBe(3)
      const a = renderer.node('a')
      expect(a?.label).toBe('A')
      expect(a?.kind).toBe('service')
      expect(a?.desc).toBe('node a')
      expect(a?.url).toBe('https://example.com/a')
      expect(renderer.node('missing')).toBeUndefined()
      expect([...renderer.nodes()].map((n) => n.id).sort()).toEqual(['a', 'b', 'c'])
      expect([...renderer.nodes({ kinds: new Set(['service']) })].map((n) => n.id).sort()).toEqual(['a', 'c'])
      expect([...renderer.neighbours('b')].sort()).toEqual(['a', 'c'])
    })

    it('raises loaded with the added ids', async () => {
      const events: SceneEvent[] = []
      renderer.on('loaded', (e) => events.push(e))

      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      expect(events).toHaveLength(1)
      expect(events[0].nodes).toBe(3)
      expect(events[0].links).toBe(2)
      expect(events[0].changes.addedNodes.sort()).toEqual(['a', 'b', 'c'])
      expect(events[0].changes.addedLinks.sort()).toEqual([linkKey('a', 'b'), linkKey('b', 'c')].sort())
    })

    it('reports nodes a later snapshot drops as removed', async () => {
      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      const events: SceneEvent[] = []
      renderer.on('loaded', (e) => events.push(e))
      renderer.applySnapshot({ nodes: [{ id: 'a' }, { id: 'd' }], links: [] })
      await harness.settle(renderer)

      expect(events[0].changes.removedNodes.sort()).toEqual(['b', 'c'])
      expect(events[0].changes.addedNodes).toEqual(['d'])
      expect(events[0].changes.updatedNodes).toEqual(['a'])
      expect(renderer.node('b')).toBeUndefined()
    })

    it('applies a delta and removes a removed node\'s links with it', async () => {
      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      const events: SceneEvent[] = []
      renderer.on('changed', (e) => events.push(e))

      const result = renderer.applyDelta({
        upsertNodes: [{ id: 'd', label: 'D' }, { id: 'a', label: 'A2' }],
        upsertLinks: [{ source: 'd', target: 'a' }],
        removeNodes: ['c'],
      })
      await harness.settle(renderer)

      expect(result.ok).toBe(true)
      expect(renderer.node('a')?.label).toBe('A2')
      expect(renderer.node('c')).toBeUndefined()
      expect([...renderer.neighbours('b')]).toEqual(['a'])
      expect(events).toHaveLength(1)
      expect(events[0].changes.removedLinks).toEqual([linkKey('b', 'c')])
      expect(events[0].changes.addedNodes).toEqual(['d'])
    })

    it('rejects a delta whole when a link names an unknown node', async () => {
      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      const result = renderer.applyDelta({
        upsertNodes: [{ id: 'd' }],
        upsertLinks: [{ source: 'd', target: 'nowhere' }],
      })

      expect(result.ok).toBe(false)
      expect(result.ok === false && result.reason).toContain('nowhere')
      expect(renderer.node('d')).toBeUndefined()
    })

    it('rejects a delta that links to a node it also removes', async () => {
      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      const result = renderer.applyDelta({ removeNodes: ['a'], upsertLinks: [{ source: 'a', target: 'c' }] })

      expect(result.ok).toBe(false)
      expect(renderer.node('a')).toBeDefined()
    })

    it('rejects activities on unknown links and counts them', async () => {
      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      const rejected: string[] = []
      renderer.on('activityRejected', (e) => rejected.push(e.activityId))

      renderer.emitActivity({ id: 'ok', source: 'a', target: 'b' })
      renderer.emitActivity({ id: 'bad', source: 'a', target: 'c' })

      expect(rejected).toEqual(['bad'])
      expect(renderer.stats().activitiesRejected).toBe(1)
    })

    it('clears to an empty scene and reports the removals', async () => {
      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      const events: SceneEvent[] = []
      renderer.on('loaded', (e) => events.push(e))
      renderer.clear()
      await harness.settle(renderer)

      expect(renderer.size).toBe(0)
      expect(renderer.node('a')).toBeUndefined()
      expect(events[0].changes.removedNodes.sort()).toEqual(['a', 'b', 'c'])
    })

    it('picks a node under the ray and nothing elsewhere', async () => {
      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      const position = renderer.node('a')?.position()
      expect(position).toBeTruthy()

      const hit = renderer.pick(rayToward(renderer, 'a'))
      expect(hit?.kind).toBe('node')
      expect(hit?.id).toBe('a')

      const far = (position as Vector3).clone().add(new Vector3(0, 10000, 0))
      expect(renderer.pick(rayAt(far))).toBeNull()
    })

    it('does not pick hidden nodes', async () => {
      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      const ray = rayToward(renderer, 'a')
      renderer.setNodeState('a', 'hidden')

      expect(renderer.pick(ray)?.id).not.toBe('a')

      renderer.setNodeState('a', 'default')
      expect(renderer.pick(ray)?.id).toBe('a')
    })

    it('picks a link when no node is under the ray', async () => {
      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      const a = renderer.node('a')?.position() as Vector3,
            b = renderer.node('b')?.position() as Vector3,
            gap = a.distanceTo(b) - renderer.node('a')!.radius() - renderer.node('b')!.radius()

      if (gap < 4) { return }

      const hit = renderer.pick(rayAt(a.clone().lerp(b, 0.5)))
      expect(hit?.kind).toBe('link')
      expect(hit?.id).toBe(linkKey('a', 'b'))
    })

    it('ignores a snapshot or delta whose seq is not after the last one on its feed', async () => {
      renderer.applySnapshot({ ...snapshot(), feed: 'f', seq: 5 })
      await harness.settle(renderer)

      const stale = renderer.applyDelta({ feed: 'f', seq: 5, upsertNodes: [{ id: 'd' }] })
      expect(stale.ok).toBe(false)
      expect(renderer.node('d')).toBeUndefined()

      expect(renderer.applyDelta({ feed: 'f', seq: 6, upsertNodes: [{ id: 'd' }] }).ok).toBe(true)
      expect(renderer.applyDelta({ feed: 'other', seq: 1, upsertNodes: [{ id: 'e' }] }).ok).toBe(true)

      renderer.applySnapshot({ nodes: [{ id: 'z' }], links: [], feed: 'f', seq: 3 })
      await harness.settle(renderer)
      expect(renderer.node('z')).toBeUndefined()
      expect(renderer.node('d')).toBeDefined()
    })

    it('ignores state and hover for unknown ids', () => {
      expect(() => renderer.setNodeState('missing', 'active')).not.toThrow()
      expect(() => renderer.setHover({ kind: 'node', id: 'missing' })).not.toThrow()
      expect(() => renderer.setHover(null)).not.toThrow()
    })

    it('stops calling a listener once unsubscribed', async () => {
      let calls = 0
      const off = renderer.on('loaded', () => { calls++ })
      off()

      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      expect(calls).toBe(0)
    })
  })
}
