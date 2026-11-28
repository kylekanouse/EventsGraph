/// <reference path='../types/index.d.ts' />
import { Scene, Camera, WebGLRenderer, Group } from 'three'
import { EncodingProfile, EventDataV1 as IEventData, GraphDataV1 as IGraphData, Message, MessageSchema } from '../../contract'
import Node from './Node'
import ThreeMeshUI from 'three-mesh-ui'
import VRControlsUI from './VRControlsUI'
import TWEEN, { Tween } from '../lib/tween/tween'
import ObserverController from './ObserverController'
import { NodePointerEventMessage } from '../types/NodePointerEventMessage'
import EGNodeFocusedObserved from './observers/EGNodeFocusedObserved'
import EventsGraphStaticObservers from './EventsGraphStaticObservers'
import CommandsObserved from './observers/CommandsObserved'
import IEventsGraphControls from '../domain/IEventsGraphControls'
import { CommandMessage } from '../types/CommandMessage'
import CommandNext from './commands/CommandNext'
import CommandPrev from './commands/CommandPrev'
import KeysController from './KeysController'
import Entity from './Entity'
import Stats from 'stats.js'
import { Id, SceneRenderer } from '../engine/scene/SceneRenderer'
import {
  LinearAssociation, activityFromV1, activityFromV2, deltaFromV1, deltaFromV2, snapshotFromV1, snapshotFromV2,
} from '../engine/scene/ContractAdapter'
import { createProfileEncoding } from '../encoding/encode'
import { createDefaultEncoding } from '../engine/render/defaultEncoding'
import LegacyForceGraphRenderer from '../engine/legacy/LegacyForceGraphRenderer'
import LegacyEntityBridge from '../engine/legacy/LegacyEntityBridge'
import AFramePointerSource from '../engine/host/AFramePointerSource'
import AFrameSceneHost from '../engine/host/AFrameSceneHost'
import EngineRenderer from '../engine/EngineRenderer'
import { createLayoutWorker } from '../engine/layout/createLayoutWorker'

// Sub-managers
import AudioManager from './AudioManager'
import SceneManager from './SceneManager'
import NodeInteractionManager from './NodeInteractionManager'
import StreamProgressManager from './StreamProgressManager'
import FocusManager from './FocusManager'
import InteractionModeManager from './InteractionModeManager'

/**
 * CONST
 */

export type RendererKind = 'legacy' | 'engine'

export const rendererFromQuery = (search: string): RendererKind =>
  (new URLSearchParams(search).get('renderer') === 'engine') ? 'engine' : 'legacy'

const initLoadSoundUrl              : string                        = __INIT_SOUND_LOAD_URL__,
      initLoadSoundVol              : number                        = 0.2,
      defaultStatsPanelID           : 0 | 1 | 2                     = 0 // 0: fps, 1: ms, 2: mb, 3+: custom

/**
 * EventsGraph
 *
 * @description Main orchestrator class for the EventsGraph client
 * @class
 */

export default class EventsGraph implements IEventsGraphControls<EventsGraph> {

  private _id                         : string

  private _renderer                   : SceneRenderer

  private _host                       : AFrameSceneHost | undefined

  private _bridge                     : LegacyEntityBridge

  private _association                : LinearAssociation             = new LinearAssociation()

  private _vrControlsUI               : VRControlsUI

  private _commandsOB                 : CommandsObserved

  private _stats                      : Stats | undefined

  // Sub-managers
  private _audioManager               : AudioManager
  private _sceneManager               : SceneManager
  private _interactionManager         : NodeInteractionManager
  private _progressManager            : StreamProgressManager

  private _kindFilter                 : Set<string> | undefined

  private _hiddenByFilter             : Set<Id>                       = new Set()

  /**
   * constructor
   *
   * @param {string} id
   * @param {HTMLElement} ele
   * @param loadingText
   */

  constructor(id: string, ele: HTMLElement, loadingText = "Loading", renderer: RendererKind = rendererFromQuery(window.location.search)) {

    this._id                  = id

    // Initialize sub-managers
    this._audioManager        = new AudioManager(initLoadSoundUrl, initLoadSoundVol)
    this._sceneManager        = new SceneManager()
    this._progressManager     = new StreamProgressManager(loadingText, () => this.scene)

    this._renderer            = (renderer === 'engine') ? this._createEngine(ele) : new LegacyForceGraphRenderer({
                                  element: ele,
                                  getScene: () => this.scene,
                                  getRenderer: () => this._sceneManager.renderer,
                                  getAudioListener: () => this._audioManager.listener,
                                })
    this._bridge              = new LegacyEntityBridge(this._renderer)
    this._interactionManager  = new NodeInteractionManager({
                                  renderer: this._renderer,
                                  pointer: new AFramePointerSource(() => ele.querySelector('a-scene'), () => this.camera),
                                  resolveNode: (id: Id) => this._bridge.node(id),
                                })
    this._renderer.on('loaded', () => this._applyKindFilter())
    this._renderer.on('changed', () => this._applyKindFilter())

    // Create instance of VR controls
    this._vrControlsUI        = new VRControlsUI()

    // Setup Observed
    this._commandsOB          = ObserverController.addObserved<CommandMessage>(new CommandsObserved(this.id)) as CommandsObserved

    // Setup Stats
    this._stats               = (__ENABLE_STATS__ === true) ? new Stats() : undefined

    // Init instance
    this._init()
  }

  /**
   * ########################################################## GETTER / SETTER
   */

  get id(): string { return this._id }

  get scene(): Scene { return this._sceneManager.scene }

  get camera(): Camera { return this._sceneManager.camera }

  get cameraGroup(): Group { return this._sceneManager.cameraGroup }

  /**
   * ########################################################## Private
   */

  /**
   * _init
   *
   * @description initializes Event Graph with default properties
   * @private
   */

  private _init(): EventsGraph {

    // Install global focus guard for HUD → scene focus recovery
    FocusManager.attachGlobalFocusGuard()
    FocusManager.patchAFrameKeyCapture()

    // Initialize interaction mode manager
    const rootElement = document.querySelector('.events-graph-app') as HTMLElement
    if (rootElement) {
      InteractionModeManager.init(rootElement)
    }

    // Subscribe to mode changes for A-Frame control toggling
    InteractionModeManager.onModeChange((mode) => {
      this._toggleAFrameControls(mode === 'scene-focus')
    })

    // Expose InteractionModeManager on window for console testing (Phase 2)
    ;(window as any).InteractionModeManager = InteractionModeManager

    // set default stats panel
    if (this._stats) {
      this._stats.showPanel(defaultStatsPanelID)
      document.body.appendChild(this._stats.dom)
    }

    // Initialize static observers
    EventsGraphStaticObservers.init(this)

    // Setup render function callback
    requestAnimationFrame((time: number): void => {
      this._render(time)
    })

    // Initialize interaction manager with node-clicked handler
    this._interactionManager.init(this._onNodeClicked.bind(this))

    return this._initScene()
               ._initCursor()
               ._initCommands()
  }

  private _createEngine(ele: HTMLElement): SceneRenderer {

    this._host = new AFrameSceneHost(ele)

    const engine = new EngineRenderer({
      element: ele,
      getScene: () => this.scene,
      getCamera: () => this.camera,
      getRenderer: () => this._sceneManager.renderer,
      getAudioListener: () => this._audioManager.listener,
      createLayoutPort: createLayoutWorker,
    })

    this._host.attach(engine.root, (time: number, timeDelta: number): void => { engine.tick(time, timeDelta) })

    return engine
  }

  /**
   * _toggleAFrameControls
   *
   * @description Enables or disables A-Frame look-controls and wasd-controls on the camera entity.
   *              Only toggles the `enabled` property. pointerLockEnabled is set once at init
   *              in _initCursor. Avoids pause()/play() which break the tick loop.
   * @param {boolean} enabled
   * @private
   */
  private _toggleAFrameControls(enabled: boolean): void {
    const cameraEl = document.querySelector('[camera]') as any
    if (!cameraEl) { return }

    cameraEl.setAttribute('look-controls', 'enabled', String(enabled))
    cameraEl.setAttribute('wasd-controls', 'enabled', String(enabled))
  }

  /**
   * _initCursor
   *
   * @description Injects the a-cursor element into the A-Frame camera after the scene is created.
   *              Also enables pointerLockEnabled on look-controls once and forces listener
   *              re-registration so the pointerlockchange handler is active from the start.
   * @private
   * @returns {EventsGraph}
   */

  private _initCursor(): EventsGraph {
    const camera = document.querySelector('[camera]') as any
    if (!camera) { return this }

    const cursor = document.createElement('a-cursor')
    cursor.setAttribute('color', 'lavender')
    cursor.setAttribute('opacity', '0.5')
    // The reticle only shows gaze; NodeInteractionManager does the picking.
    cursor.setAttribute('raycaster', 'objects: __none__')
    cursor.setAttribute('fuse', 'false')
    camera.appendChild(cursor)

    // Enable pointer lock on look-controls once. A-Frame's update() has a bug
    // (operator precedence on line 93) that prevents re-registration when
    // pointerLockEnabled changes, so we force it manually.
    // Defer until the scene canvas exists to avoid "cannot read 'canvas'" errors.
    camera.setAttribute('look-controls', 'pointerLockEnabled', 'true')
    const scene = document.querySelector('a-scene') as any
    const forceReRegister = (): void => {
      const lc = camera.components?.['look-controls']
      if (lc) {
        lc.removeEventListeners()
        lc.addEventListeners()
      }
    }
    if (scene?.canvas) {
      forceReRegister()
    } else if (scene) {
      scene.addEventListener('render-target-loaded', forceReRegister, { once: true })
    }

    return this
  }

  /**
   * _initCommands
   *
   * @returns {EventsGraph}
   */

  private _initCommands(): EventsGraph {

    this._commandsOB.addCommand(new CommandNext(this))
    this._commandsOB.addCommand(new CommandPrev(this))

    KeysController.init()

    return this
  }

  /**
   * _initScene
   *
   * @private
   * @returns {EventsGraph}
   */

  private _initScene(): EventsGraph {

    this._sceneManager.initScene(
      (renderer: WebGLRenderer, _scene: Scene, _camera: Camera, _renderTarget: any): void => {
        this._sceneManager.captureRenderer(renderer)
      }
    )

    return this
  }

  // Re-applied after every change, so nodes that arrive later follow the filter too.
  private _applyKindFilter(): void {
    const filter = this._kindFilter
    for (const node of this._renderer.nodes()) {
      const hide = filter !== undefined && !filter.has(node.kind ?? '')
      if (hide && !this._hiddenByFilter.has(node.id)) {
        this._renderer.setNodeState(node.id, 'hidden')
        this._hiddenByFilter.add(node.id)
      } else if (!hide && this._hiddenByFilter.has(node.id)) {
        this._renderer.setNodeState(node.id, 'default')
        this._hiddenByFilter.delete(node.id)
      }
    }
    ;[...this._hiddenByFilter].forEach((id) => { if (!this._renderer.node(id)) { this._hiddenByFilter.delete(id) } })
  }

  private _beforeData(): void {
    if (this._renderer.size === 0) {
      this._audioManager.playInitLoadingSound()
    }
    this.hideLoader()
  }

  /**
   * _onNodeClicked
   *
   * @description method to handle a node being clicked from an EventsGraph scope
   * @param {NodePointerEventMessage} event
   * @returns {EventsGraph}
   */

  private _onNodeClicked(event: NodePointerEventMessage): EventsGraph {

    const node = event.node

    if (node) {
      this.focusEntity(node)
    }

    return this
  }

  /**
   * _render
   *
   * @description main method called on every frame
   * @param {number} time
   * @private
   */

  private _render(time: number): void {

    if (this._stats) { this._stats.begin() }

    // Update VR Controls
    ThreeMeshUI.update()

    // Update Tweening functionality
    TWEEN.update(time)

    this._interactionManager.update(time)

    if (this._stats) { this._stats.end() }

    requestAnimationFrame((time: number): void => {
      this._render(time)
    })
  }

  /**
   * ########################################################## PUBLIC
   */

  /**
   * activateControls
   *
   * @param {Node} node
   * @returns {EventsGraph}
   */

  activateControls(node: Node): EventsGraph { this._vrControlsUI.activate(node); return this }

  /**
   * activateCursor
   *
   * @returns {EventsGraph}
   */

  activateCursor(): EventsGraph { this._interactionManager.activateCursor(); return this }

  /**
   * clear
   *
   * @description clears out existing graph data
   * @returns {EventsGraph}
   */

  clear(): EventsGraph {

    if (!this._renderer.size) { return this }

    EventsGraphStaticObservers.clear()

    this._interactionManager.deactivateAllNodes(() => this.getFocusedNode())
    this._vrControlsUI.deactivate()
    this._renderer.clear()
    this._association.reset()
    this._kindFilter = undefined
    this._hiddenByFilter.clear()

    return this
  }

  /**
   * deactivateCursor
   *
   * @returns {EventsGraph}
   */

  deactivateCursor(): EventsGraph { this._interactionManager.deactivateCursor(); return this }

  /**
   * focusEntity
   *
   * @param {Entity<any>} entity
   * @returns {EventsGraph}
   */

  focusEntity(entity: Entity<any>): EventsGraph { entity.onFocused(); return this }

  /**
   * getFocusedNode
   *
   * @returns {Node | undefined}
   */

  getFocusedNode(): Node | undefined { return EGNodeFocusedObserved.node }

  /**
   * hideLoader
   *
   * @description removes the loader object from the scene
   * @returns {EventsGraph}
   */

  hideLoader(): EventsGraph {
    this._progressManager.hideLoader()
    return this
  }

  /**
   * loadGraphData
   *
   * @param {IGraphData} data
   * @returns {EventsGraph}
   */

  loadGraphData(data: IGraphData): EventsGraph {

    this._beforeData()
    this._renderer.applySnapshot(snapshotFromV1(data))

    return this
  }

  /**
   * moveCameraToEntity
   *
   * @param {Entity<any>} entity
   * @returns {EventsGraph}
   */

  moveCameraToEntity(entity: Entity<any>): EventsGraph {

    const position = entity.position()

    if (!position) { return this }

    new Tween(this.cameraGroup.position)
          .to({ x: position.x, y: position.y, z: position.z + 50 })
          .easing(TWEEN.Easing.Quadratic.Out)
          .start()

    return this
  }

  /**
   * next
   *
   * @returns {EventsGraph}
   */

  next(): EventsGraph { this._commandsOB.sendCommand({ commandID: 'next' }); return this }

  /**
   * prev
   *
   * @returns {EventsGraph}
   */

  prev(): EventsGraph { this._commandsOB.sendCommand({ commandID: 'prev' }); return this }

  /**
   * sendEventFromData
   *
   * @param {IEventData} data
   * @returns {EventsGraph}
   */

  sendEventFromData(data: IEventData): EventsGraph {
    this._renderer.emitActivity(activityFromV1(data))
    return this
  }

  /**
   * showLoader
   *
   * @returns {EventsGraph}
   */

  showLoader(progress?: number): EventsGraph {
    this._progressManager.showLoader(progress)
    return this
  }

  /**
   * updateGraphData
   *
   * @param {IGraphData} data
   * @param {string | number} rootNodeID
   * @returns {EventsGraph}
   */

  updateGraphData(data: IGraphData, rootNodeID?: string | number): EventsGraph {

    const renderer = this._renderer,
          delta = this._association.link(deltaFromV1(data), {
            size: renderer.size,
            has: (id: Id): boolean => renderer.node(id) !== undefined,
            firstId: (): Id | undefined => { for (const node of renderer.nodes()) { return node.id } return undefined },
          }, (rootNodeID === undefined) ? undefined : String(rootNodeID))

    this._beforeData()

    const result = renderer.applyDelta(delta)
    if (!result.ok) {
      console.warn('EventsGraph | graph update rejected: ' + result.reason)
    }

    return this
  }

  /**
   * applyMessage
   *
   * @description applies one contract v2 message; v2 sources send their own links, so nothing is chained
   * @param {Message} message
   * @returns {EventsGraph}
   */

  applyMessage(message: Message): EventsGraph {

    const checked = MessageSchema.safeParse(message)
    if (!checked.success) {
      console.warn('EventsGraph | message outside the contract ignored', checked.error.issues)
      return this
    }

    const valid = checked.data

    switch (valid.type) {
      case 'snapshot':
        this._beforeData()
        this._renderer.applySnapshot(snapshotFromV2(valid))
        break
      case 'delta': {
        this._beforeData()
        const result = this._renderer.applyDelta(deltaFromV2(valid))
        if (!result.ok) { console.warn('EventsGraph | delta rejected: ' + result.reason) }
        break
      }
      case 'activity':
        this._renderer.emitActivity(activityFromV2(valid.activity))
        break
      case 'progress':
        this.updateProgressText(valid.progress)
        break
      case 'complete':
        this.hideLoader()
        break
      case 'error':
        console.warn(`EventsGraph | feed ${valid.feed} error ${valid.code}: ${valid.message}`)
        this.hideLoader()
        break
    }

    return this
  }

  // No profile restores today's look.
  setEncodingProfile(profile?: EncodingProfile): EventsGraph {
    this._renderer.setEncoding(profile ? createProfileEncoding(profile) : createDefaultEncoding())
    return this
  }

  onLayoutStopped(cb: () => void): EventsGraph { this._renderer.on('settled', () => cb()); return this }

  drawCalls(): number | undefined { return this._renderer.stats().drawCalls }

  layoutMsPerTick(): number | undefined { return this._renderer.stats().layoutMsPerTick }

  activityCounts(): { inFlight?: number, dropped?: number, rejected: number } {
    const stats = this._renderer.stats()
    return { inFlight: stats.activitiesInFlight, dropped: stats.activitiesDropped, rejected: stats.activitiesRejected }
  }

  // Matches an id first, then an exact label (ignoring case) that only one node has.
  focusNodeByRef(ref: string): { ok: true, node: { id: Id, label?: string, kind?: string } } | { ok: false, reason: string } {

    let node = this._bridge.node(ref)
    if (!node) {
      const wanted = ref.toLowerCase()
      const matches = [...this._renderer.nodes()].filter((handle) => handle.label?.toLowerCase() === wanted)
      if (matches.length > 1) { return { ok: false, reason: `${matches.length} nodes are labelled ${ref}; use an id` } }
      node = matches.length ? this._bridge.node(matches[0].id) : undefined
    }
    if (!node) { return { ok: false, reason: `no node ${ref} in the scene` } }

    const handle = this._renderer.node(String(node.id))
    if (this._hiddenByFilter.has(String(node.id))) { return { ok: false, reason: `node ${ref} is hidden by the kind filter` } }

    this.focusEntity(node)
    return { ok: true, node: { id: String(node.id), label: handle?.label, kind: handle?.kind } }
  }

  // No kinds shows every node again.
  setKindFilter(kinds?: string[] | null): { shown: number, hidden: number } {
    this._kindFilter = kinds ? new Set(kinds) : undefined
    this._applyKindFilter()
    return { shown: this._renderer.size - this._hiddenByFilter.size, hidden: this._hiddenByFilter.size }
  }

  describeScene(options: { kind?: string, limit?: number } = {}): Record<string, unknown> {

    const kinds: Record<string, number> = {}
    const listed: Array<{ id: Id, label?: string, kind?: string, hidden?: true }> = []
    const limit = Math.max(0, Math.min(options.limit ?? 50, 500))

    for (const node of this._renderer.nodes()) {
      const kind = node.kind ?? '(none)'
      kinds[kind] = (kinds[kind] || 0) + 1
      if (listed.length < limit && (options.kind === undefined || node.kind === options.kind)) {
        listed.push({ id: node.id, label: node.label, kind: node.kind, ...(this._hiddenByFilter.has(node.id) ? { hidden: true as const } : {}) })
      }
    }

    const focused = this.getFocusedNode()
    const stats = this._renderer.stats()
    return {
      nodeCount: stats.nodes,
      linkCount: stats.links,
      kinds,
      focused: focused ? { id: String(focused.id), label: focused.label, kind: focused.type } : null,
      filter: this._kindFilter ? [...this._kindFilter] : null,
      nodes: listed,
    }
  }

  /**
   * updateProgressText
   *
   * @param progress
   */

  updateProgressText(progress?: number): EventsGraph {
    this._progressManager.updateProgressText(progress)
    return this
  }
}
