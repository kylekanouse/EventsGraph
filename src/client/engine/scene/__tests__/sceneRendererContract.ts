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

// Where a ray enters a sphere, or undefined when it misses; from inside a sphere, where it leaves, as pick() does.
const entry = (ray: Ray, centre: Vector3, r: number): number | undefined => {
  const oc = centre.clone().sub(ray.origin), tca = oc.dot(ray.direction), d2 = oc.lengthSq() - tca * tca
  if (d2 > r * r) { return undefined }
  const thc = Math.sqrt(r * r - d2), t = tca - thc
  return t >= 0 ? t : tca + thc
}

// A ray that enters the node's sphere before any other node's, from the first of several directions that has one.
// Spheres are compared where the ray enters them, so a large node centred behind the target still counts.
const rayToward = (renderer: SceneRenderer, id: string): Ray => {
  const target = renderer.node(id)?.position() as Vector3,
        radius = renderer.node(id)?.radius() as number,
        others = [...renderer.nodes()].filter((n) => n.id !== id).map((n) => ({ p: n.position() as Vector3, r: n.radius() })),
        centroid = others.reduce((sum, o) => sum.add(o.p), new Vector3()).divideScalar(Math.max(1, others.length)),
        axes = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0]],
        diagonals = [1, -1].flatMap((x) => [1, -1].flatMap((y) => [1, -1].map((z) => [x, y, z]))),
        candidates = [target.clone().sub(centroid), ...[...axes, ...diagonals].map(([x, y, z]) => new Vector3(x, y, z))]
          .filter((d) => d.lengthSq() > 1e-6).map((d) => d.clone().normalize())

  for (const d of candidates) {
    const ray = new Ray(target.clone().addScaledVector(d, 500), d.clone().negate()),
          reach = entry(ray, target, radius) as number
    if (others.every(({ p, r }) => { const t = entry(ray, p, r); return t === undefined || t > reach + 1 })) { return ray }
  }

  throw new Error(`no ray reaches ${id} before every other node: the nodes overlap, so the layout has not separated them`)
}

// A ray that passes through the link and nowhere near anything else: clear of every node's sphere, since a node under
// the ray is picked before any link, and clear of every other link. Undefined when the layout leaves no such ray.
const rayOntoLink = (renderer: SceneRenderer, source: string, target: string): Ray | undefined => {
  const NODE_MARGIN = 1, LINK_CLEARANCE = 3,
        nodes = [...renderer.nodes()].map((n) => ({ id: n.id, p: n.position() as Vector3, r: n.radius() })),
        at = (id: string): Vector3 => nodes.find((n) => n.id === id)?.p as Vector3,
        a = at(source), b = at(target), along = b.clone().sub(a),
        others = nodes.flatMap((n) => [...renderer.links(n.id)].filter((end) => end.direction === 'out').map((end) => end.link))
          .filter((link) => linkKey(link.source, link.target) !== linkKey(source, target))
          .map((link) => ({ start: at(link.source), end: at(link.target) })),
        axes = [[0, 0, 1], [1, 0, 0], [0, 1, 0]].map(([x, y, z]) => new Vector3(x, y, z)),
        // Across the link first: the normal of each plane the link makes with another node keeps the ray farthest from it.
        across = [...nodes.filter((n) => n.id !== source && n.id !== target).map((n) => along.clone().cross(n.p.clone().sub(a))),
                  ...axes.map((axis) => along.clone().cross(axis))],
        directions = [...across, ...axes].filter((d) => d.lengthSq() > 1e-6).flatMap((d) => [d.clone().normalize(), d.clone().normalize().negate()])

  for (const t of [0.5, 0.25, 0.75, 0.125, 0.875]) {
    const point = a.clone().lerp(b, t)
    for (const d of directions) {
      const ray = new Ray(point.clone().addScaledVector(d, 500), d.clone().negate())
      if (nodes.every(({ p, r }) => entry(ray, p, r + NODE_MARGIN) === undefined)
        && others.every(({ start, end }) => ray.distanceSqToSegment(start, end) > LINK_CLEARANCE * LINK_CLEARANCE)) { return ray }
    }
  }

  return undefined
}

// The layout is still spreading when settle first returns, and a link can lie wholly inside its end nodes' spheres
// until it has spread further. Keeps settling, for up to two seconds, until a ray onto the link exists.
const openRayOntoLink = async (harness: SceneRendererHarness, renderer: SceneRenderer, source: string, target: string): Promise<Ray | undefined> => {
  const end = Date.now() + 2000
  let ray = rayOntoLink(renderer, source, target)
  while (!ray && Date.now() < end) {
    await harness.settle(renderer)
    ray = rayOntoLink(renderer, source, target)
  }
  return ray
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

    it('picks where a ray meets a flat plane, and nothing for a ray parallel to it or pointing away', () => {
      expect(renderer.pickPlane(new Ray(new Vector3(10, 100, -20), new Vector3(0, -1, 0)), { axis: 'y', at: 0 })).toEqual([10, 0, -20])
      expect(renderer.pickPlane(new Ray(new Vector3(0, 0, 500), new Vector3(0.6, 0, -0.8)), { axis: 'z', at: 0 })?.map((v) => Math.round(v))).toEqual([375, 0, 0])
      expect(renderer.pickPlane(new Ray(new Vector3(0, 100, 0), new Vector3(1, 0, 0)), { axis: 'y', at: 0 })).toBeUndefined()
      expect(renderer.pickPlane(new Ray(new Vector3(0, 100, 0), new Vector3(0, 1, 0)), { axis: 'y', at: 0 })).toBeUndefined()
    })

    it('picks a link when no node is under the ray', async ({ skip }) => {
      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      const ray = await openRayOntoLink(harness, renderer, 'a', 'b')
      if (!ray) { return skip('the layout left no ray onto the link that is clear of every node') }

      const hit = renderer.pick(ray)
      expect(hit?.kind).toBe('link')
      expect(hit?.id).toBe(linkKey('a', 'b'))
    })

    it('neither picks a link to a hidden node nor counts its activity as rejected', async ({ skip }) => {
      renderer.applySnapshot(snapshot())
      await harness.settle(renderer)

      const ray = await openRayOntoLink(harness, renderer, 'a', 'b')
      if (!ray) { return skip('the layout left no ray onto the link that is clear of every node') }

      const rejected = renderer.stats().activitiesRejected
      expect(renderer.pick(ray)?.id).toBe(linkKey('a', 'b'))

      renderer.setNodeState('b', 'hidden')
      expect(renderer.pick(ray)?.id).not.toBe(linkKey('a', 'b'))
      renderer.emitActivity({ id: 'x', kind: 'call', source: 'a', target: 'b' })
      expect(renderer.stats().activitiesRejected).toBe(rejected)

      renderer.setNodeState('b', 'default')
      expect(renderer.pick(ray)?.id).toBe(linkKey('a', 'b'))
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

    it('returns the contract records it holds, without store fields, and each link of a node with its direction', async () => {
      renderer.applySnapshot({
        nodes: [{ id: 'a', label: 'A', attrs: { status: 'ok' } }, { id: 'b' }, { id: 'c' }],
        links: [{ source: 'a', target: 'b', kind: 'calls', attrs: { rps: 3 } }, { source: 'c', target: 'a' }],
      })
      await harness.settle(renderer)

      expect(renderer.record('a')).toEqual({ id: 'a', label: 'A', attrs: { status: 'ok' } })
      expect(renderer.record('missing')).toBeUndefined()
      expect(renderer.linkRecord('a', 'b')).toEqual({ source: 'a', target: 'b', kind: 'calls', attrs: { rps: 3 } })
      expect(renderer.linkRecord('b', 'a')).toBeUndefined()
      expect([...renderer.links('a')].map(({ link, direction }) => `${direction}:${link.source}→${link.target}`).sort())
        .toEqual(['in:c→a', 'out:a→b'])
      expect([...renderer.links('missing')]).toEqual([])

      expect(renderer.record('a')).toBe(renderer.record('a'))
      expect(Object.isFrozen(renderer.record('a'))).toBe(true)
      const before = renderer.record('a')

      renderer.applyDelta({ upsertNodes: [{ id: 'a', label: 'A', attrs: { status: 'down' } }], upsertLinks: [{ source: 'a', target: 'b', attrs: { rps: 9 } }] })
      expect(renderer.record('a')).not.toBe(before)
      expect(renderer.record('a')?.attrs).toEqual({ status: 'down' })
      expect(renderer.linkRecord('a', 'b')).toEqual({ source: 'a', target: 'b', attrs: { rps: 9 } })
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
