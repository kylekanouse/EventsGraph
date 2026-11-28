// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { Mesh, Scene } from 'three'

const { fakes } = vi.hoisted(() => ({ fakes: [] as any[] }))

// Stands in for 3d-force-graph-vr: records calls, and "digests" graphData the way the library does
// (creates __threeObj, assigns positions, resolves link endpoints to node objects).
vi.mock('3d-force-graph-vr', async () => {
  const { Mesh } = await import('three')
  class FakeForceGraph {
    calls: string[] = []
    data: any = { nodes: [], links: [] }
    nodeObject: ((node: any) => any) | undefined
    engineStop: (() => void) | undefined
    emitted: any[] = []
    proxy: any

    constructor() {
      this.proxy = new Proxy(this, {
        get: (target: any, prop: string | symbol) => (prop in target)
          ? target[prop]
          : (..._args: unknown[]) => { target.calls.push(String(prop)); return target.proxy },
      })
      fakes.push(this)
      return this.proxy
    }

    graphData(data?: any) {
      if (data === undefined) { return this.data }
      this.data = data
      const byId = new Map(data.nodes.map((n: any) => [n.id, n]))
      data.nodes.forEach((node: any, index: number) => {
        if (!node.__threeObj && this.nodeObject) { node.__threeObj = this.nodeObject(node) }
        if (node.x === undefined) { node.x = index * 100; node.y = 0; node.z = 0 }
        node.__threeObj?.position.set(node.x, node.y, node.z)
        node.__threeObj?.updateMatrixWorld(true)
      })
      data.links.forEach((link: any) => {
        if (!link.__lineObj) { link.__lineObj = new Mesh() }
        if (typeof link.source !== 'object') { link.source = byId.get(link.source) }
        if (typeof link.target !== 'object') { link.target = byId.get(link.target) }
      })
      return this.proxy
    }

    nodeThreeObject(fn: (node: any) => any) { this.nodeObject = fn; return this.proxy }

    onEngineStop(fn: () => void) { this.engineStop = fn; return this.proxy }

    emitParticle(link: any) { this.emitted.push(link); return this.proxy }

    linkVisible: ((link: any) => boolean) | undefined

    linkVisibility(fn: (link: any) => boolean) { this.linkVisible = fn; this.calls.push('linkVisibility'); return this.proxy }

    refresh() { return this.proxy }

    _destructor() {}
  }

  return { default: FakeForceGraph }
})

// jsdom has no 2D canvas for SpriteText to draw on.
vi.mock('three-spritetext', async () => {
  const { Object3D } = await import('three')
  class FakeSpriteText extends Object3D {
    text: string
    color: string = ''
    textHeight: number = 0
    constructor(text: string) { super(); this.text = text }
  }
  return { default: FakeSpriteText }
})

const { sounds } = vi.hoisted(() => ({ sounds: [] as any[] }))

vi.mock('../../../lib/Sound', () => ({
  default: class FakeSound {
    constructor(public url: string, public listener: unknown, public source: any) { sounds.push(this) }
    play() { return this }
  },
}))

import LegacyForceGraphRenderer from '../LegacyForceGraphRenderer'
import { describeSceneRendererContract } from '../../scene/__tests__/sceneRendererContract'
import { linkKey } from '../../scene/SceneRenderer'

const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 20))

const createElement = (): HTMLElement => {
  const element = document.createElement('div')
  const camera = document.createElement('a-entity')
  camera.setAttribute('camera', '')
  camera.appendChild(document.createElement('a-text'))
  camera.appendChild(document.createElement('a-text'))
  element.appendChild(camera)
  return element
}

const create = (scene: Scene = new Scene()): LegacyForceGraphRenderer =>
  new LegacyForceGraphRenderer({ element: createElement(), getScene: () => scene, getAudioListener: () => ({}) as any })

describeSceneRendererContract('LegacyForceGraphRenderer', { create, settle: () => settle() })

describe('LegacyForceGraphRenderer', () => {

  let renderer: LegacyForceGraphRenderer
  let scene: Scene

  const fake = (): any => fakes[fakes.length - 1]

  beforeEach(async () => {
    scene = new Scene()
    renderer = create(scene)
    renderer.applySnapshot({
      nodes: [{ id: 'a', label: 'A', desc: 'about a' }, { id: 'b', label: 'B' }],
      links: [{ source: 'a', target: 'b', label: 'a to b' }],
    })
    await settle()
  })

  afterEach(() => { renderer.dispose() })

  it('leaves the library\'s own raycasting off', () => {
    const interactive = ['onNodeHover', 'onNodeClick', 'onLinkHover', 'onLinkClick', 'nodeLabel', 'linkLabel', 'nodeDesc', 'linkDesc']
    expect(fake().calls.filter((call: string) => interactive.includes(call))).toEqual([])
  })

  it('shows the active state with a highlight material and scale, and restores both', () => {
    const obj = fake().data.nodes.find((n: any) => n.id === 'a').__threeObj as Mesh
    const base = obj.material

    renderer.setNodeState('a', 'active')
    expect(obj.material).not.toBe(base)
    expect(obj.scale.x).toBeCloseTo(1.3)

    renderer.setNodeState('a', 'default')
    expect(obj.material).toBe(base)
    expect(obj.scale.x).toBe(1)
  })

  it('keeps a node\'s state across a delta', async () => {
    const obj = fake().data.nodes.find((n: any) => n.id === 'a').__threeObj as Mesh
    const base = obj.material

    renderer.setNodeState('a', 'active')
    renderer.applyDelta({ upsertNodes: [{ id: 'c' }], upsertLinks: [{ source: 'c', target: 'a' }] })
    await settle()

    expect(obj.material).not.toBe(base)
    expect(renderer.node('a')?.position()).toBeTruthy()
  })

  it('fills the tooltip on node hover and clears it after', () => {
    const [label, desc] = Array.from((renderer as any)._options.element.querySelectorAll('a-text')) as Element[]

    renderer.setHover({ kind: 'node', id: 'a' })
    expect(label.getAttribute('value')).toBe('A')
    expect(desc.getAttribute('value')).toBe('about a')

    renderer.setHover(null)
    expect(label.getAttribute('value')).toBe('')
  })

  it('shows one reused label on link hover', () => {
    renderer.setHover({ kind: 'link', id: linkKey('a', 'b') })
    const labels = scene.children.filter((child: any) => child.text === 'a to b')
    expect(labels).toHaveLength(1)
    expect(labels[0].visible).toBe(true)

    renderer.setHover(null)
    expect(labels[0].visible).toBe(false)

    renderer.setHover({ kind: 'link', id: linkKey('a', 'b') })
    expect(scene.children.filter((child: any) => child.text === 'a to b')).toHaveLength(1)
  })

  it('hides a hidden node\'s links with a fresh accessor once per batch, and sends no particle along them', async () => {
    const link = fake().data.links[0], before = fake().linkVisible, set = (): number => fake().calls.filter((c: string) => c === 'linkVisibility').length
    const count = set()
    expect(fake().linkVisible(link)).toBe(true)

    renderer.setNodeState('b', 'hidden')
    renderer.setNodeState('a', 'hidden')
    await Promise.resolve()
    expect(set()).toBe(count + 1)
    expect(fake().linkVisible).not.toBe(before)
    expect(fake().linkVisible(link)).toBe(false)

    renderer.emitActivity({ id: 'x', source: 'a', target: 'b' })
    expect(fake().emitted).toHaveLength(0)

    renderer.setNodeState('a', 'default')
    renderer.setNodeState('b', 'default')
    await Promise.resolve()
    expect(fake().linkVisible(link)).toBe(true)
  })

  it('emits a particle on the link object the library holds', () => {
    renderer.emitActivity({ id: 'x', source: 'a', target: 'b' })
    expect(fake().emitted).toHaveLength(1)
    expect(fake().data.links).toContain(fake().emitted[0])
  })

  it('plays activity sound from its own anchor at the link, never from the library\'s link object', () => {
    sounds.length = 0
    renderer.emitActivity({ id: 'x', source: 'a', target: 'b' })

    const link = fake().data.links[0]
    expect(sounds).toHaveLength(1)
    expect(sounds[0].source).not.toBe(link.__lineObj)
    expect(scene.children).toContain(sounds[0].source)
    expect(sounds[0].source.position.x).toBeCloseTo((link.source.x + link.target.x) / 2)
  })

  it('raises settled when the layout stops', () => {
    const settled = vi.fn()
    renderer.on('settled', settled)
    fake().engineStop()
    expect(settled).toHaveBeenCalledTimes(1)
  })
})
