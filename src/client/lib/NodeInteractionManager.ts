import { Raycaster, Ray, Intersection } from 'three'
import Cursor from './Cursor'
import { NodePointerEventMessage } from '../types/NodePointerEventMessage'
import NodeClickedObserved from './observers/NodeClickedObserved'
import EntitiesOnStageObserved from './observers/EntitiesOnStageObserved'
import VRControlsOnStageObserved from './observers/VRControlsOnStageObserved'
import Entity from './Entity'
import Node from './Node'
import InteractionModeManager from './InteractionModeManager'
import { Id, PickResult, PickTarget, SceneRenderer } from '../engine/scene/SceneRenderer'
import { PointerRay, PointerSourceId } from '../engine/host/AFramePointerSource'

// The library's own raycasters ran on this interval; graph picks are O(nodes), so they keep it.
const PICK_INTERVAL_MS: number = 100

export interface PointerRays {
  rays(): PointerRay[]
  ray(source: PointerSourceId): Ray | undefined
  attach(onSelect: (source: PointerSourceId) => void): unknown
  readonly isImmersive: boolean
}

export interface NodeInteractionDeps {
  renderer: SceneRenderer
  pointer: PointerRays
  resolveNode: (id: Id) => Node | undefined
}

type Target = { distance: number, ui?: any, entity?: Entity<any>, graph?: PickTarget }

// Where pointer gestures go once a selection model exists. A click on a node still reaches the node's entity, whose
// focus the selection follows; links, empty space and double-clicks come here.
export interface PointerHandlers {
  hover(target: PickTarget | null): void
  select(target: PickTarget | null, details: boolean): void
}

/**
 * NodeInteractionManager
 *
 * @description Owns the pointer: resolves rays to UI objects and scene nodes, and drives hover, click and select
 */

export default class NodeInteractionManager {

  private _deps: NodeInteractionDeps
  private _currentNode: Entity<any> | undefined
  private _hover: PickTarget | null = null
  private _isIntersecting: boolean = false
  private _cursor: Cursor = new Cursor()
  private _raycaster: Raycaster = new Raycaster()
  private _selectState: boolean = false
  private _lastPickAt: number = -Infinity
  private _lastPicks: Map<PointerSourceId, PickResult> = new Map()

  private _onNodeClickedHandler: ((event: NodePointerEventMessage) => void) | undefined

  private _raycastTargets: any[] = []

  private _raycastTargetsVersion: number | undefined

  private _handlers: PointerHandlers | undefined

  private _modeAtPointerDown: InteractionMode = 'scene-focus'

  constructor(deps: NodeInteractionDeps) {
    this._deps = deps
  }

  get currentNode(): Entity<any> | undefined { return this._currentNode }

  set currentNode(node: Entity<any> | undefined) { this._currentNode = node }

  get isIntersecting(): boolean { return this._isIntersecting }

  setHandlers(handlers: PointerHandlers | undefined): void { this._handlers = handlers }

  /**
   * init
   *
   * @param onNodeClicked callback when a node is clicked at EventsGraph scope
   * @returns {NodeInteractionManager}
   */

  init(onNodeClicked: (event: NodePointerEventMessage) => void): NodeInteractionManager {

    this._onNodeClickedHandler = onNodeClicked

    NodeClickedObserved.onUpdate({ cb: this._onNodeClickedInternal.bind(this) })

    this._deps.pointer.attach(this._onSelect.bind(this))

    this._initWindowListeners()

    return this
  }

  private _initWindowListeners(): void {

    // Pointer events come before mouse events, so this sees the mode before a canvas mousedown switches it.
    window.addEventListener('pointerdown', (): void => { this._selectState = true; this._modeAtPointerDown = InteractionModeManager.mode })
    window.addEventListener('pointerup', (): void => { this._selectState = false })
    window.addEventListener('touchstart', (): void => { this._selectState = true })
    window.addEventListener('touchend', (): void => { this._selectState = false })

    document.addEventListener('click', this._onClick.bind(this))
    document.addEventListener('dblclick', this._onDblClick.bind(this))
  }

  // Clicks on the A-Frame canvas count regardless of interaction mode: pointerlockchange can flip the mode to 'hud' between mousedown and click.
  private _onClick(event: MouseEvent): void {

    const target = event.target as HTMLElement
    if (!target) { return }
    const isCanvas = target.tagName === 'CANVAS' && target.closest('a-scene') !== null
    if (!isCanvas) { return }

    if (!this._currentNode) {
      if (!this._handlers) { return }
      if (this._hover?.kind === 'link') { this._handlers.select(this._hover, false) } else if (!this._hover && this._modeAtPointerDown === 'scene-focus') { this._handlers.select(null, false) }
      return
    }

    const nodeEvent = event as NodePointerEventMessage
    if (this._currentNode instanceof Node) { nodeEvent.node = this._currentNode }
    this._currentNode.onClick(nodeEvent)
  }

  private _onDblClick(): void {
    if (this._handlers && this._hover) { this._handlers.select(this._hover, true) }
  }

  // A laser trigger selects whatever that hand points at.
  private _onSelect(source: PointerSourceId): void {

    if (InteractionModeManager.mode !== 'scene-focus') { return }

    const ray = this._deps.pointer.ray(source)
    if (!ray) { return }

    const target = this._resolve(ray, this._deps.renderer.pick(ray))

    if (target?.ui) {
      target.ui.setState('selected')
    } else if (target?.entity) {
      target.entity.onClick()
    } else if (this._handlers) {
      this._handlers.select(target?.graph?.kind === 'link' ? target.graph : null, false)
    }
  }

  private _onNodeClickedInternal(event: NodePointerEventMessage): void {
    if (this._onNodeClickedHandler) {
      this._onNodeClickedHandler(event)
    }
  }

  activateCursor(): void { this._cursor.activate() }

  deactivateCursor(): void { this._cursor.deactivate() }

  deactivateAllNodes(getFocusedNode: () => Node | undefined): void {
    getFocusedNode()?.onBlurred()
  }

  private _raycastUI(ray: Ray): Intersection | undefined {

    let closest: Intersection | undefined

    this._raycaster.ray.copy(ray)

    this._getRaycastTargets().forEach((obj: any): void => {
      if (!obj.parent) { return }

      try {
        const hit: Intersection | undefined = this._raycaster.intersectObject(obj, true)[0]

        if (hit && (!closest || hit.distance < closest.distance)) {
          hit.object = obj
          closest = hit
        }
      } catch {
        // Object removed mid-frame; skip it
      }
    })

    return closest
  }

  private _getRaycastTargets(): any[] {

    const version: number | undefined = EntitiesOnStageObserved.version

    if (version === undefined || version !== this._raycastTargetsVersion) {
      this._raycastTargets = [...EntitiesOnStageObserved.objs.values()]
      this._raycastTargetsVersion = version
    }

    return this._raycastTargets
  }

  private _resolve(ray: Ray, pick: PickResult): Target | undefined {

    const ui = this._raycastUI(ray)

    if (ui && (!pick || ui.distance <= pick.distance)) {
      const obj: any = ui.object
      if (obj.isUI) { return { distance: ui.distance, ui: obj } }
      return { distance: ui.distance, entity: EntitiesOnStageObserved.entitiesOnStage.get(obj.name) }
    }

    if (!pick) { return undefined }

    return {
      distance: pick.distance,
      graph: { kind: pick.kind, id: pick.id, ...(pick.ends ? { ends: pick.ends } : {}) },
      entity: (pick.kind === 'node') ? this._deps.resolveNode(pick.id) : undefined,
    }
  }

  private _setHover(target: PickTarget | null): void {

    const same = (this._hover === target) || (!!this._hover && !!target && this._hover.kind === target.kind && this._hover.id === target.id)
    if (same) { return }

    this._hover = target
    this._deps.renderer.setHover(target)
    this._handlers?.hover(target)

    const canvas = document.querySelector('a-scene canvas')
    canvas?.classList.toggle('a-mouse-cursor-hover', !!target && !this._deps.pointer.isImmersive && !document.pointerLockElement)
  }

  private _setCurrent(entity: Entity<any> | undefined): void {

    if (entity === this._currentNode) { return }

    this._currentNode?.onOut()
    this._currentNode = entity
    entity?.onHover()
  }

  /**
   * update
   *
   * @description Called every frame to resolve the pointer and update hover state
   * @param {number} nowMs
   */

  update(nowMs: number = performance.now()): void {

    if (InteractionModeManager.mode !== 'scene-focus') {
      // Losing pointer lock mid-press enters HUD mode, and the click that follows still needs its target.
      if (!this._selectState) {
        this._isIntersecting = false
        this._setHover(null)
        this._setCurrent(undefined)
      }
      return
    }

    const rays = this._deps.pointer.rays()

    if (!rays.length) { return }

    const repick = (nowMs - this._lastPickAt) >= PICK_INTERVAL_MS
    if (repick) { this._lastPickAt = nowMs }

    let nearest: Target | undefined

    rays.forEach(({ source, ray }: PointerRay): void => {
      if (repick) { this._lastPicks.set(source, this._deps.renderer.pick(ray)) }
      const target = this._resolve(ray, this._lastPicks.get(source) || null)
      if (target && (!nearest || target.distance < nearest.distance)) { nearest = target }
    })

    const target = nearest as Target | undefined

    this._isIntersecting = !!target

    if (target?.ui) {
      target.ui.setState(this._selectState ? 'selected' : 'hovered')
    }

    this._setHover(target?.graph || null)
    this._setCurrent(target?.entity)

    VRControlsOnStageObserved.objsOnStage.forEach((obj: any): void => {
      if (obj !== target?.ui) {
        obj.setState('idle')
      }
    })
  }
}
