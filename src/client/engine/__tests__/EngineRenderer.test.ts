// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { Mesh, Ray, Scene, Vector3 } from 'three'

// jsdom has no 2D canvas for SpriteText or the icon atlas to draw on.
vi.mock('three-spritetext', async () => {
  const { Object3D } = await import('three')
  class FakeSpriteText extends Object3D {
    text: string
    color: string = ''
    textHeight: number = 0
    material = { map: undefined, dispose: () => {} }
    constructor(text: string) { super(); this.text = text }
  }
  return { default: FakeSpriteText }
})

HTMLCanvasElement.prototype.getContext = (() => null) as any
import EngineRenderer from '../EngineRenderer'
import { describeSceneRendererContract } from '../scene/__tests__/sceneRendererContract'
import { DEFAULT_LAYOUT_PARAMS } from '../layout/layoutProtocol'
import { linkKey, SceneRenderer } from '../scene/SceneRenderer'

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const createElement = (): HTMLElement => {
  const element = document.createElement('div')
  const camera = document.createElement('a-entity')
  camera.setAttribute('camera', '')
  element.appendChild(camera)
  return element
}

const fastParams = { ...DEFAULT_LAYOUT_PARAMS, ticksPerSecond: 1000, framesPerSecond: 1000, cooldownTicks: 400 }

const create = (scene: Scene = new Scene(), placementSeed?: () => string): EngineRenderer => new EngineRenderer({
  element: createElement(),
  getScene: () => scene,
  layoutParams: fastParams,
  placementSeed,
})

const separated = (renderer: SceneRenderer): boolean => {
  const nodes = [...renderer.nodes()].map((n) => ({ p: n.position(), r: n.radius() }))
  return nodes.every((a, i) => nodes.slice(i + 1).every((b) => !a.p || !b.p || a.p.distanceTo(b.p) >= a.r + b.r))
}

// New nodes start on top of each other and the layout runs on timers, so a fixed wait can end before the first
// frame on a busy machine. Waits until no two nodes overlap instead, and gives up after two seconds.
const settle = async (renderer: SceneRenderer): Promise<void> => {
  const end = Date.now() + 2000
  do {
    await wait(5)
    renderer.tick(0, 16)
  } while (!separated(renderer) && Date.now() < end)
}

describeSceneRendererContract('EngineRenderer', { create, settle })

describe('EngineRenderer', () => {

  let renderer: EngineRenderer
  let scene: Scene

  beforeEach(() => {
    scene = new Scene()
    renderer = create(scene)
  })

  afterEach(() => { renderer.dispose() })

  const load = (): void => renderer.applySnapshot({
    nodes: [{ id: 'a', label: 'A', desc: 'about a' }, { id: 'b', label: 'B' }, { id: 'c', icon: 'https://example.com/c.png' }],
    links: [{ source: 'a', target: 'b', label: 'a to b' }, { source: 'b', target: 'c' }],
  })

  it('draws no link to a hidden node, and no activity on it, until the node is shown again', async () => {
    load()
    await settle(renderer)

    const lines = scene.getObjectByName('eg-link-layer') as any,
          slot = renderer.store.link(linkKey('a', 'b'))!.slot,
          segment = (): number[] => Array.from((lines.geometry.getAttribute('position').array as Float32Array).slice(slot * 6, slot * 6 + 6))

    expect(segment().some((v) => v !== 0)).toBe(true)

    renderer.setNodeState('b', 'hidden')
    renderer.tick(0, 16)
    expect(segment()).toEqual([0, 0, 0, 0, 0, 0])
    renderer.emitActivity({ id: 'x', kind: 'call', source: 'a', target: 'b' })
    renderer.emitActivity({ id: 'y', kind: 'call', node: 'b' })
    expect(renderer.stats().activitiesInFlight).toBe(0)

    renderer.setNodeState('b', 'default')
    renderer.tick(0, 16)
    expect(segment().some((v) => v !== 0)).toBe(true)
  })

  it('hides one link on its own, and keeps it hidden while the link is updated', async () => {
    load()
    await settle(renderer)

    const lines = scene.getObjectByName('eg-link-layer') as any,
          slot = renderer.store.link(linkKey('a', 'b'))!.slot,
          segment = (): number[] => Array.from((lines.geometry.getAttribute('position').array as Float32Array).slice(slot * 6, slot * 6 + 6))

    renderer.setLinkHidden('a', 'b', true)
    expect(renderer.applyDelta({ seq: 2, upsertLinks: [{ source: 'a', target: 'b', label: 'renamed' }] } as never).ok).toBe(true)
    renderer.tick(0, 16)
    expect(segment()).toEqual([0, 0, 0, 0, 0, 0])
    renderer.setLinkHidden('a', 'b', false)
    renderer.tick(0, 16)
    expect(segment().some((v) => v !== 0)).toBe(true)
  })

  it('draws a link of several relation types as strands side by side, and hides them one by one', async () => {
    renderer.applySnapshot({ nodes: [{ id: 'a' }, { id: 'b' }], links: [{ source: 'a', target: 'b', kind: 'in', kinds: ['in', 'near'] }] })
    await settle(renderer)

    const lines = scene.getObjectByName('eg-link-layer') as any,
          slot = renderer.store.link(linkKey('a', 'b'))!.slot,
          strand = (i: number): number[] => Array.from((lines.geometry.getAttribute('position').array as Float32Array).slice((slot * 2 + i) * 6, (slot * 2 + i) * 6 + 6)),
          point = (v: number[], at: 0 | 3): Vector3 => new Vector3(v[at], v[at + 1], v[at + 2])

    renderer.tick(0, 16)
    const [first, second] = [strand(0), strand(1)]
    const a = renderer.node('a')!.position()!, b = renderer.node('b')!.position()!
    const across = point(first, 0).sub(point(second, 0))
    expect(across.length()).toBeGreaterThan(0)
    expect(across.dot(b.clone().sub(a))).toBeCloseTo(0, 3)
    expect(point(first, 0).add(point(second, 0)).multiplyScalar(0.5).distanceTo(a)).toBeCloseTo(0, 3)
    expect(point(first, 3).sub(point(second, 3)).distanceTo(across)).toBeCloseTo(0, 3)

    renderer.setLinkHidden('a', 'b', [false, true])
    renderer.tick(0, 16)
    expect(strand(0).some((v) => v !== 0)).toBe(true)
    expect(strand(1)).toEqual([0, 0, 0, 0, 0, 0])
  })

  it('draws every node and link in a fixed number of draws', async () => {
    load()
    await settle(renderer)

    const meshes = scene.getObjectsByProperty('isInstancedMesh', true)
    const lines = scene.getObjectsByProperty('isLineSegments', true)
    expect(meshes.length).toBeLessThanOrEqual(2)
    expect(lines).toHaveLength(1)

    const many = Array.from({ length: 500 }, (_, i) => ({ id: 'n' + i }))
    renderer.applySnapshot({ nodes: many, links: many.slice(1).map((n, i) => ({ source: n.id, target: 'n' + i })) })
    await settle(renderer)

    expect(scene.getObjectsByProperty('isInstancedMesh', true).length).toBeLessThanOrEqual(2)
    expect(scene.getObjectsByProperty('isLineSegments', true)).toHaveLength(1)
  })

  it('places a new node near its existing neighbour, not at the origin', async () => {
    renderer.applySnapshot({ nodes: [{ id: 'a' }], links: [] })
    await settle(renderer)
    renderer.pin('a')

    const a = renderer.node('a')!.position()!.clone()
    renderer.applyDelta({ upsertNodes: [{ id: 'b' }], upsertLinks: [{ source: 'b', target: 'a' }] })

    const b = renderer.node('b')!.position()!
    expect(b.distanceTo(a)).toBeLessThan(15)
  })

  it('holds a node\'s constrained axes where it is told while the layout runs', async () => {
    load()
    await settle(renderer)
    renderer.constrain('a', { x: 40, y: -20, z: 10 })

    renderer.applyDelta({ upsertNodes: [{ id: 'd' }], upsertLinks: [{ source: 'd', target: 'a' }] })
    await wait(30)
    renderer.tick(0, 16)

    expect(renderer.node('a')!.position()!.distanceTo(new Vector3(40, -20, 10))).toBeLessThan(0.01)
  })

  it('gives node positions and picks in world coordinates through the world transform', async () => {
    renderer.applySnapshot({ nodes: [{ id: 'a' }], links: [] })
    await settle(renderer)
    renderer.constrain('a', { x: 10, y: 0, z: 0 })
    renderer.setWorldTransform({ position: [0, 1, -2], yaw: 0, scale: 0.01 })

    const at = renderer.node('a')!.position()!
    expect([at.x, at.y, at.z].map((v) => Number(v.toFixed(3)))).toEqual([0.1, 1, -2])
    const hit = renderer.pick(new Ray(new Vector3(0.1, 1, 0), new Vector3(0, 0, -1)))
    expect(hit).toMatchObject({ kind: 'node', id: 'a' })
    expect(hit!.distance).toBeGreaterThan(1.9)
    expect(hit!.distance).toBeLessThan(2)
    expect(renderer.worldTransform.scale).toBe(0.01)
  })

  it('keeps a pinned node in place while the layout runs', async () => {
    load()
    await settle(renderer)
    renderer.pin('a')
    const before = renderer.node('a')!.position()!.clone()

    renderer.applyDelta({ upsertNodes: [{ id: 'd' }, { id: 'e' }], upsertLinks: [{ source: 'd', target: 'a' }, { source: 'e', target: 'a' }] })
    await wait(30)
    renderer.tick(0, 16)

    expect(renderer.node('a')!.position()!.distanceTo(before)).toBeLessThan(0.01)
  })

  it('raises settled once the layout stops', async () => {
    let settled = 0
    renderer.on('settled', () => { settled++ })
    load()

    for (let i = 0; i < 100 && !settled; i++) { await wait(10) }

    expect(settled).toBe(1)
  })

  it('reuses freed slots', async () => {
    load()
    renderer.applyDelta({ removeNodes: ['a'] })
    renderer.applyDelta({ upsertNodes: [{ id: 'z' }] })
    expect(renderer.store.nodeHighWater).toBe(3)
  })

  it('shows hover as an instance tint, not by changing the shared material', async () => {
    load()
    await settle(renderer)

    const spheres = scene.getObjectsByProperty('isInstancedMesh', true)[0] as Mesh
    const material = spheres.material

    renderer.setHover({ kind: 'node', id: 'a' })
    renderer.setNodeState('b', 'active')
    renderer.tick(0, 16)

    expect(spheres.material).toBe(material)
  })

  it('shows the link label on link hover and hides it on node hover', async () => {
    load()
    await settle(renderer)

    renderer.setHover({ kind: 'link', id: linkKey('a', 'b') })
    const labels = scene.getObjectsByProperty('text', 'a to b')
    expect(labels).toHaveLength(1)
    expect(labels[0].visible).toBe(true)

    renderer.setHover({ kind: 'node', id: 'a' })
    expect(labels[0].visible).toBe(false)
  })

  it('picks the nearer of two nodes on one ray', async () => {
    renderer.applySnapshot({ nodes: [{ id: 'near' }, { id: 'far' }], links: [] })
    await settle(renderer)
    renderer.pin('near'); renderer.pin('far')

    const store = renderer.store, layout = (renderer as any)._layout
    layout.place(store.slotOf('near'), 0, 0, 0)
    layout.place(store.slotOf('far'), 0, 0, -100)

    const hit = renderer.pick(new Ray(new Vector3(0, 0, 200), new Vector3(0, 0, -1)))
    expect(hit?.id).toBe('near')
  })

  it('draws link activities and node pulses from one pool, and reports them in stats', async () => {
    load()
    await settle(renderer)

    renderer.emitActivity({ id: '1', source: 'a', target: 'b' })
    renderer.emitActivity({ id: '2', node: 'c' })
    renderer.emitActivity({ id: '3', node: 'missing' })

    const stats = renderer.stats()
    expect(stats.activitiesInFlight).toBe(2)
    expect(stats.activitiesRejected).toBe(1)
    expect(scene.getObjectsByProperty('name', 'eg-activity-layer')).toHaveLength(1)
  })

  it('re-encodes every node and activity when the encoding changes', async () => {
    load()
    await settle(renderer)

    const red: [number, number, number] = [1, 0, 0]
    let seen: any
    renderer.setEncoding({
      node: (node) => ({ size: 4, color: red, charge: node.id === 'a' ? -200 : undefined }),
      link: () => ({ color: [0, 0, 1], distance: 60 }),
      activity: (_activity, context) => { seen = context; return { color: [0, 1, 0], radius: 3, durationMs: 500 } },
    })

    const slot = renderer.store.slotOf('b') as number
    expect(Array.from(renderer.store.nodeColor.subarray(slot * 3, slot * 3 + 3))).toEqual(red)
    expect(renderer.store.charge(renderer.store.slotOf('a') as number)).toBe(-200)
    expect(renderer.node('b')?.radius()).toBe(4)

    renderer.emitActivity({ id: 'x', source: 'a', target: 'b' })
    expect(seen.onNode).toBe(false)
    expect(renderer.stats().activitiesInFlight).toBe(1)
  })

  it('nudges the layout locally for a delta and globally for a snapshot', async () => {
    const sent: any[] = []
    const layout = (renderer as any)._layout
    const original = layout.sendTopology.bind(layout)
    layout.sendTopology = (change: any) => { sent.push(change); original(change) }

    load()
    renderer.applyDelta({ upsertNodes: [{ id: 'd' }], upsertLinks: [{ source: 'd', target: 'a' }] })

    expect(sent.map((change) => change.scope)).toEqual(['global', 'local'])
  })
})

describe('EngineRenderer initial placement', () => {

  const graph = {
    nodes: ['hub', 'a', 'b', 'c', 'd'].map((id) => ({ id })),
    links: ['a', 'b', 'c', 'd'].map((id) => ({ source: id, target: 'hub' })),
  }

  const initialPositions = (seed: string): number[][] => {
    const renderer = create(new Scene(), () => seed)
    renderer.applySnapshot(graph)
    const out = graph.nodes.map(({ id }) => renderer.node(id)!.position()!.toArray())
    renderer.dispose()
    return out
  }

  it('starts the same feed in the same place every time it loads, and differently under another seed', () => {
    const first = initialPositions('quakes/live')

    expect(initialPositions('quakes/live')).toEqual(first)
    expect(initialPositions('routing/tiers').slice(1)).not.toEqual(first.slice(1))
  })
})
