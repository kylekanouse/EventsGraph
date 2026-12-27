// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { Mesh, MeshBasicMaterial, PlaneGeometry, Ray, Vector3 } from 'three'

let mockMode: InteractionMode = 'scene-focus'
vi.mock('../InteractionModeManager', () => ({
  default: {
    get mode() { return mockMode },
  }
}))

vi.mock('../Cursor', () => {
  function MockCursor(this: any) {
    this.activate = vi.fn()
    this.deactivate = vi.fn()
  }
  return { default: MockCursor }
})

const { stage } = vi.hoisted(() => ({
  stage: { objs: new Map<string, any>(), entitiesOnStage: new Map<string, any>(), version: 0 },
}))

vi.mock('../observers/EntitiesOnStageObserved', () => ({
  default: {
    get objs() { return stage.objs },
    get entitiesOnStage() { return stage.entitiesOnStage },
    get version() { return stage.version },
  }
}))

vi.mock('../observers/NodeClickedObserved', () => ({
  default: { onUpdate: vi.fn() }
}))

vi.mock('../observers/VRControlsOnStageObserved', () => ({
  default: { objsOnStage: new Set() }
}))

vi.mock('../Node', () => ({ default: class MockNode {} }))

import NodeInteractionManager, { PointerRays } from '../NodeInteractionManager'
import Node from '../Node'
import { PickResult } from '../../engine/scene/SceneRenderer'
import { PointerSourceId } from '../../engine/host/AFramePointerSource'

const ray = (): Ray => new Ray(new Vector3(0, 0, 100), new Vector3(0, 0, -1))

const makeNode = (id: string): any => {
  const node: any = Object.create(Node.prototype)
  node.id = id
  node.onHover = vi.fn(() => node)
  node.onOut = vi.fn(() => node)
  node.onClick = vi.fn(() => node)
  node.onDblClick = vi.fn(() => node)
  return node
}

describe('NodeInteractionManager', () => {

  let pick: ReturnType<typeof vi.fn>
  let setHover: ReturnType<typeof vi.fn>
  let pointer: PointerRays & { select?: (source: PointerSourceId) => void }
  let nodes: Map<string, any>
  let nim: NodeInteractionManager
  let now: number

  const tick = (): void => { now += 200; nim.update(now) }

  beforeEach(() => {
    mockMode = 'scene-focus'
    stage.objs = new Map()
    stage.entitiesOnStage = new Map()
    stage.version++

    nodes = new Map([['a', makeNode('a')], ['b', makeNode('b')]])
    pick = vi.fn((): PickResult => null)
    setHover = vi.fn()

    pointer = {
      isImmersive: false,
      rays: vi.fn(() => [{ source: 'mouse' as PointerSourceId, ray: ray() }]),
      ray: vi.fn(() => ray()),
      attach: vi.fn((onSelect: (source: PointerSourceId) => void) => { pointer.select = onSelect }),
    }

    nim = new NodeInteractionManager({
      renderer: { pick, setHover } as any,
      pointer,
      resolveNode: (id: string) => nodes.get(id),
    })
    nim.init(vi.fn())
    now = 0
  })

  describe('update()', () => {

    it('does not pick in HUD mode', () => {
      mockMode = 'hud'
      tick()
      expect(pick).not.toHaveBeenCalled()
    })

    it('ends the hover on entering HUD mode', () => {
      const hover = vi.fn()
      nim.setHandlers({ hover, select: vi.fn() })
      pick.mockReturnValue({ kind: 'node', id: 'a', distance: 10 })
      tick()
      mockMode = 'hud'
      tick()
      expect(setHover).toHaveBeenLastCalledWith(null)
      expect(hover).toHaveBeenLastCalledWith(null)
      expect(nodes.get('a').onOut).toHaveBeenCalledOnce()
      expect(nim.currentNode).toBeUndefined()
      expect(nim.isIntersecting).toBe(false)
    })

    it('keeps the target of a press that enters HUD mode until the button is released', () => {
      pick.mockReturnValue({ kind: 'node', id: 'a', distance: 10 })
      tick()
      window.dispatchEvent(new Event('pointerdown'))
      mockMode = 'hud'
      tick()
      expect(nim.currentNode).toBe(nodes.get('a'))
      window.dispatchEvent(new Event('pointerup'))
      tick()
      expect(nim.currentNode).toBeUndefined()
    })

    it('hovers the node the renderer picks, and moves hover when the pick changes', () => {
      pick.mockReturnValue({ kind: 'node', id: 'a', distance: 50 })
      tick()

      expect(setHover).toHaveBeenLastCalledWith({ kind: 'node', id: 'a' })
      expect(nodes.get('a').onHover).toHaveBeenCalledTimes(1)
      expect(nim.currentNode).toBe(nodes.get('a'))

      pick.mockReturnValue({ kind: 'node', id: 'b', distance: 50 })
      tick()

      expect(nodes.get('a').onOut).toHaveBeenCalledTimes(1)
      expect(nodes.get('b').onHover).toHaveBeenCalledTimes(1)

      pick.mockReturnValue(null)
      tick()

      expect(setHover).toHaveBeenLastCalledWith(null)
      expect(nim.currentNode).toBeUndefined()
    })

    it('hovers a link without making it the current node', () => {
      pick.mockReturnValue({ kind: 'link', id: 'a→b', distance: 50 })
      tick()

      expect(setHover).toHaveBeenLastCalledWith({ kind: 'link', id: 'a→b' })
      expect(nim.currentNode).toBeUndefined()
    })

    it('picks the graph at most once per interval', () => {
      nim.update(1000)
      nim.update(1016)
      nim.update(1032)
      expect(pick).toHaveBeenCalledTimes(1)

      nim.update(1100)
      expect(pick).toHaveBeenCalledTimes(2)
    })

    it('prefers a UI object nearer than the picked node', () => {
      const panel = new Mesh(new PlaneGeometry(100, 100), new MeshBasicMaterial())
      panel.name = 'a-panel'
      panel.position.set(0, 0, 50)
      panel.updateMatrixWorld(true)
      const parent = new Mesh()
      parent.add(panel)
      const panelEntity = makeNode('a-panel')

      stage.objs = new Map([['a-panel', panel]])
      stage.entitiesOnStage = new Map([['a-panel', panelEntity]])
      stage.version++

      pick.mockReturnValue({ kind: 'node', id: 'a', distance: 90 })
      tick()

      expect(nim.currentNode).toBe(panelEntity)
      expect(setHover).not.toHaveBeenCalledWith({ kind: 'node', id: 'a' })
    })
  })

  describe('clicks', () => {

    it('ignores clicks outside the scene canvas', () => {
      nim.currentNode = nodes.get('a')
      document.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      expect(nodes.get('a').onClick).not.toHaveBeenCalled()
    })

    it('clicks the current node from the scene canvas', () => {
      nim.currentNode = nodes.get('a')

      const aScene = document.createElement('a-scene')
      const canvas = document.createElement('canvas')
      aScene.appendChild(canvas)
      document.body.appendChild(aScene)

      canvas.dispatchEvent(new MouseEvent('click', { bubbles: true }))

      expect(nodes.get('a').onClick).toHaveBeenCalledTimes(1)
      expect(nodes.get('a').onClick.mock.calls[0][0].node).toBe(nodes.get('a'))

      document.body.removeChild(aScene)
    })

    it('selects what a laser points at when its trigger is pressed', () => {
      pick.mockReturnValue({ kind: 'node', id: 'b', distance: 40 })

      pointer.select?.('right')

      expect(pointer.ray).toHaveBeenCalledWith('right')
      expect(nodes.get('b').onClick).toHaveBeenCalledTimes(1)
    })

    it('ignores laser select in HUD mode', () => {
      mockMode = 'hud'
      pick.mockReturnValue({ kind: 'node', id: 'b', distance: 40 })

      pointer.select?.('left')

      expect(nodes.get('b').onClick).not.toHaveBeenCalled()
    })
  })
})
