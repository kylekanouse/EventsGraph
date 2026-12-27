/// <reference path='../types/index.d.ts' />
import { Scene, Camera, Group, Quaternion, Vector3 } from 'three'
import { Message } from '../../contract'
import Node from './Node'
import ThreeMeshUI from 'three-mesh-ui'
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
import { rigPositionFacing } from './math'
import Stats from 'stats.js'
import { AudioSettings, Id, NodeState, SceneEncoding, SceneRenderer, WorldTransform } from '../engine/scene/SceneRenderer'
import Navigation, { DesktopMode, HeadsetMode, HomePose } from '../engine/host/Navigation'
import Semantics from '../viewmodel/Semantics'
import SceneFeed, { FeedObserver } from '../feed/SceneFeed'
import SceneEntityBridge from './SceneEntityBridge'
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
import NodeFocusedObserved from './observers/NodeFocusedObserved'
import { NodeFocusedMessage } from '../types/NodeFocusedMessage'
import SelectionBridge, { LegacyFocus } from './SelectionBridge'
import ViewFilter from '../viewmodel/ViewFilter'
import Layers from '../viewmodel/Layers'
import { EntityRef } from '../viewmodel/refs'

/**
 * CONST
 */

const initLoadSoundUrl              : string                        = __INIT_SOUND_LOAD_URL__,
      initLoadSoundVol              : number                        = 0.2,
      defaultStatsPanelID           : 0 | 1 | 2                     = 0, // 0: fps, 1: ms, 2: mb, 3+: custom
      CAMERA_FOCUS_DISTANCE         : number                        = 50

export interface EventsGraphOptions {
  loadingText?: string
  placementSeed?: () => string
  focus?: [number, number, number]
}

/**
 * EventsGraph
 *
 * @description Main orchestrator class for the EventsGraph client
 * @class
 */

export default class EventsGraph implements IEventsGraphControls<EventsGraph> {

  private _id                         : string

  private _renderer                   : SceneRenderer

  private _host                       : AFrameSceneHost

  private _bridge                     : SceneEntityBridge

  private _commandsOB                 : CommandsObserved

  private _stats                      : Stats | undefined

  // Sub-managers
  private _audioManager               : AudioManager
  private _sceneManager               : SceneManager
  private _interactionManager         : NodeInteractionManager
  private _progressManager            : StreamProgressManager

  private _feed                       : SceneFeed

  private _filter                     : ViewFilter                    = new ViewFilter()

  private _layers                     : Layers                        = new Layers()

  private _linksHidden                : boolean                       = false

  private _selected                   : () => EntityRef | undefined   = () => undefined

  private _drawn                      : Map<Id, NodeState>            = new Map()

  private _offFilter                  : Array<() => void>             = []

  private _headset                    : { update(): void } | undefined

  /**
   * constructor
   *
   * @param {string} id
   * @param {HTMLElement} ele
   * @param options
   */

  constructor(id: string, ele: HTMLElement, { loadingText = 'Loading', placementSeed, focus }: EventsGraphOptions = {}) {

    this._id                  = id

    // Initialize sub-managers
    this._audioManager        = new AudioManager(initLoadSoundUrl, initLoadSoundVol)
    this._host                = new AFrameSceneHost(ele)
    this._sceneManager        = new SceneManager(this._host)
    this._progressManager     = new StreamProgressManager(loadingText, () => this.scene)

    this._renderer            = this._createEngine(ele, placementSeed, focus)
    this._feed                = new SceneFeed(this._renderer, {
                                  hideLoader: (): void => { this.hideLoader() },
                                  updateProgress: (progress: number): void => { this.updateProgressText(progress) },
                                  firstData: (): void => { this._audioManager.playInitLoadingSound() },
                                })
    this._bridge              = new SceneEntityBridge(this._renderer)
    this._interactionManager  = new NodeInteractionManager({
                                  renderer: this._renderer,
                                  pointer: new AFramePointerSource(() => ele.querySelector('a-scene'), () => this.camera),
                                  resolveNode: (id: Id) => this._bridge.node(id),
                                })
    this._renderer.on('loaded', () => this._applyFilter())
    this._renderer.on('changed', () => this._applyFilter())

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

    this._navigation().setFocus(InteractionModeManager.mode === 'scene-focus')
    InteractionModeManager.onModeChange((mode) => { this._navigation().setFocus(mode === 'scene-focus') })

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

  private _createEngine(ele: HTMLElement, placementSeed?: () => string, focus?: [number, number, number]): SceneRenderer {

    const engine = new EngineRenderer({
      element: ele,
      getScene: () => this.scene,
      getCamera: () => this.camera,
      getRenderer: () => this._sceneManager.renderer,
      getAudioListener: () => this._audioManager.listener,
      createLayoutPort: createLayoutWorker,
      placementSeed,
      focus,
    })

    this._host.attach(engine.root, (time: number, timeDelta: number): void => { engine.tick(time, timeDelta) })

    return engine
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

    if (!camera.querySelector('a-cursor')) {
      const cursor = document.createElement('a-cursor')
      cursor.setAttribute('color', 'lavender')
      cursor.setAttribute('opacity', '0.5')
      // The reticle only shows gaze; NodeInteractionManager does the picking.
      cursor.setAttribute('raycaster', 'objects: __none__')
      cursor.setAttribute('fuse', 'false')
      camera.appendChild(cursor)
    }

    // Enable pointer lock on look-controls once. A-Frame's update() has a bug
    // (operator precedence on line 93) that prevents re-registration when
    // pointerLockEnabled changes, so we force it manually.
    // Defer until the scene canvas exists to avoid "cannot read 'canvas'" errors.
    camera.setAttribute('look-controls', 'pointerLockEnabled', 'true')
    const scene = document.querySelector('a-scene') as any
    // An uninitialised component's handlers are not bound yet, and its own init registers them anyway.
    const forceReRegister = (): void => {
      const lc = camera.components?.['look-controls']
      if (lc?.initialized) {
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

    this._sceneManager.initScene()

    return this
  }

  // Re-applied after every change, so nodes that arrive later follow the filter too. Only changed states are sent.
  private _applyFilter(): void {
    const states = this._filter.states(this._renderer, this._selected(), (id) => !this._layers.visibleNode(this._renderer.record(id) ?? {}))
    states.forEach((state, id) => {
      if ((this._drawn.get(id) ?? 'default') !== state) { this._renderer.setNodeState(id, state) }
    })
    this._drawn = states
    this._applyLinks()
  }

  // Walks every link only while some relation is hidden or dimmed, or once more to draw them all as declared.
  private _applyLinks(): void {
    const { visible, opacity } = this._layers.state.state
    const relations = new Set([...this._layers.state.specs.filter((spec) => spec.of === 'links').map((spec) => spec.id), ...[...Object.keys(visible), ...Object.keys(opacity)].filter((id) => id.startsWith('relation:'))])
    const any = [...relations].some((id) => !this._layers.isVisible(id) || this._layers.opacity(id) < 1)
    if (!any && !this._linksHidden) { return }
    this._linksHidden = any
    for (const node of this._renderer.nodes()) {
      for (const { link, direction } of this._renderer.links(node.id)) {
        if (direction === 'out') {
          this._renderer.setLinkHidden(link.source, link.target, this._layers.hiddenStrands(link))
          this._renderer.setLinkOpacity(link.source, link.target, this._layers.strandOpacity(link))
        }
      }
    }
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

    this._headset?.update()

    if (this._stats) { this._stats.end() }

    requestAnimationFrame((time: number): void => {
      this._render(time)
    })
  }

  /**
   * ########################################################## PUBLIC
   */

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
    this._renderer.clear()
    this._filter.reset()
    this._drawn.clear()
    this._linksHidden = false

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
   * moveCameraToEntity
   *
   * @param {Entity<any>} entity
   * @returns {EventsGraph}
   */

  moveCameraToEntity(entity: Entity<any>): EventsGraph {

    const position = entity.position()

    if (!position) { return this }

    if (this._navigation().focus(position, CAMERA_FOCUS_DISTANCE * 2)) { return this }

    const rig = this.cameraGroup.position
    const camera = this.camera.getWorldPosition(new Vector3()), forward = this.camera.getWorldDirection(new Vector3())

    new Tween(rig)
          .to(rigPositionFacing(rig, camera, forward, position, CAMERA_FOCUS_DISTANCE))
          .easing(TWEEN.Easing.Quadratic.Out)
          .start()

    return this
  }

  /**
   * setNavigation
   *
   * @description How the viewer moves in the current view: on a desktop, orbiting a home pose or flying (from it,
   *              when one is given); in a headset, the frame that puts the scene in the room and how to move it.
   */

  setNavigation(navigation: { desktop: DesktopMode, home?: HomePose, headset: HeadsetMode, frame?: WorldTransform }): EventsGraph {
    const nav = this._navigation()
    nav.setDesktop(navigation.desktop, navigation.home)
    nav.setHeadset(navigation.headset, navigation.frame)
    return this
  }

  // Orbiting or flying from where the camera is now, without going home.
  switchDesktopNavigation(mode: DesktopMode): EventsGraph {
    this._navigation().switchDesktop(mode)
    return this
  }

  home(): EventsGraph {
    this._navigation().home()
    return this
  }

  setHome(home: HomePose): EventsGraph {
    this._navigation().setHome(home)
    return this
  }

  // False in a headset.
  travelTo(pose: HomePose, ms: number): boolean { return this._navigation().travel(pose, ms) }

  get movement(): string { return this._navigation().movement }

  onMovement(listener: (movement: string) => void): () => void { return this._navigation().onMovement(listener) }

  onCameraInput(listener: () => void): () => void { return this._navigation().onInput(listener) }

  setUncovered(from: number, to: number): EventsGraph {
    this._navigation().setUncovered(from, to)
    return this
  }

  visibleAspect(): number | undefined { return this._navigation().visibleAspect() }

  // Where the gaze reticle is on the page; with the projection offset it is not the canvas's centre.
  gazeOnPage(): { x: number, y: number } | undefined {
    const canvas = (this._host.sceneElement as HTMLElement & { canvas?: HTMLCanvasElement }).canvas, camera = this.camera
    if (!canvas || !camera) { return undefined }
    const ahead = camera.getWorldPosition(new Vector3()).add(camera.getWorldDirection(new Vector3())).project(camera)
    const rect = canvas.getBoundingClientRect()
    return { x: rect.left + (ahead.x + 1) / 2 * rect.width, y: rect.top + (1 - ahead.y) / 2 * rect.height }
  }

  // False in a headset, where the person's head is the camera.
  lookFrom(pose: HomePose): boolean { return this._navigation().look(pose) }

  onMenuButton(cb: () => void): () => void { return this._host.onMenuButton(cb) }

  onImmersiveChange(cb: (immersive: boolean) => void): () => void { return this._host.onImmersiveChange(cb) }

  // Where the camera is and looks, in the scene's own coordinates.
  cameraPose(): { position: [number, number, number], forward: [number, number, number], up: [number, number, number] } | undefined {
    const camera = this.camera
    if (!camera) { return undefined }
    const world = this._renderer.worldTransform, unturn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -world.yaw)
    const position = camera.getWorldPosition(new Vector3()).sub(new Vector3(...world.position)).applyQuaternion(unturn).divideScalar(world.scale)
    const forward = camera.getWorldDirection(new Vector3()).applyQuaternion(unturn)
    const up = new Vector3(0, 1, 0).applyQuaternion(camera.getWorldQuaternion(new Quaternion())).applyQuaternion(unturn)
    return { position: position.toArray() as [number, number, number], forward: forward.toArray() as [number, number, number], up: up.toArray() as [number, number, number] }
  }

  private _navigation(): Navigation {
    return this._host.navigation({ set: (t: WorldTransform) => this._renderer.setWorldTransform(t), get: () => this._renderer.worldTransform })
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
   * showLoader
   *
   * @returns {EventsGraph}
   */

  showLoader(progress?: number): EventsGraph {
    this._progressManager.showLoader(progress)
    return this
  }

  applyMessage(message: Message): EventsGraph { this._feed.apply(message); return this }

  // Returns the encoding the scene now draws with, so swatches elsewhere match it.
  setEncoding(semantics?: Semantics): SceneEncoding { return this._feed.setEncoding(semantics) }

  // The viewer's sound controls, for cues and for the operator's first-load sound alike.
  setAudio(settings: AudioSettings): void {
    this._renderer.setAudio(settings)
    this._audioManager.setGain(settings.gain)
  }

  // Whether the operator set a first-load sound; without one the viewer plays its own system cue.
  get hasFirstLoadSound(): boolean { return !!initLoadSoundUrl }

  observeFeed(observer: FeedObserver): () => void { return this._feed.observe(observer) }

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
    if (!this._layers.visibleNode(this._renderer.record(String(node.id)) ?? {})) { return { ok: false, reason: `node ${ref} is hidden by the layers` } }

    this.focusEntity(node)
    return { ok: true, node: { id: String(node.id), label: handle?.label, kind: handle?.kind } }
  }

  legacyFocus(): LegacyFocus {
    return {
      onFocusChange: (cb) => {
        const listener = { cb: (message: NodeFocusedMessage): void => { if (message.node) { cb(String(message.node.id), message.isFocused) } } }
        NodeFocusedObserved.onUpdate(listener)
        return (): void => { NodeFocusedObserved.removeOnUpdate(listener) }
      },
      focus: (id) => {
        const node = this._bridge.node(id)
        if (!node) { return false }
        if (this.getFocusedNode() !== node) { this.focusEntity(node) }
        return true
      },
      blur: () => { this.getFocusedNode()?.onBlurred() },
      exists: (id) => this._renderer.node(id) !== undefined,
    }
  }

  get renderer(): SceneRenderer { return this._renderer }

  get isImmersive(): boolean { return this._sceneManager.renderer?.xr?.isPresenting === true }

  // The headset renderer, updated once a frame.
  attachHeadset(headset: { update(): void } | undefined): EventsGraph { this._headset = headset; return this }

  // The filter and selection the scene draws; the HUD, Find and the agent all change these view models.
  attachViewModels(filter: ViewFilter, layers: Layers, selected: () => EntityRef | undefined, onChange: Array<(cb: () => void) => () => void>, bridge: SelectionBridge): EventsGraph {
    this._offFilter.forEach((off) => off())
    this._filter = filter
    this._layers = layers
    this._selected = selected
    this._offFilter = [filter.subscribe(() => this._applyFilter()), layers.subscribe(() => this._applyFilter()), ...onChange.map((subscribe) => subscribe(() => this._applyFilter()))]
    this._interactionManager.setHandlers(bridge)
    this._applyFilter()
    return this
  }

  // No kinds shows every node again.
  setKindFilter(kinds?: string[] | null): { shown: number, hidden: number } {
    this._layers.showOnlyKinds(kinds ?? null, new Set([...this._renderer.nodes()].map((node) => node.kind ?? '')))
    const hidden = [...this._drawn.values()].filter((state) => state === 'hidden').length
    return { shown: this._renderer.size - hidden, hidden }
  }

  describeScene(options: { kind?: string, limit?: number } = {}): Record<string, unknown> {

    const kinds: Record<string, number> = {}
    const listed: Array<{ id: Id, label?: string, kind?: string, hidden?: true }> = []
    const limit = Math.max(0, Math.min(options.limit ?? 50, 500))

    for (const node of this._renderer.nodes()) {
      const kind = node.kind ?? '(none)'
      kinds[kind] = (kinds[kind] || 0) + 1
      if (listed.length < limit && (options.kind === undefined || node.kind === options.kind)) {
        listed.push({ id: node.id, label: node.label, kind: node.kind, ...(this._drawn.get(node.id) === 'hidden' ? { hidden: true as const } : {}) })
      }
    }

    const focused = this.getFocusedNode()
    const stats = this._renderer.stats()
    return {
      nodeCount: stats.nodes,
      linkCount: stats.links,
      kinds,
      focused: focused ? { id: String(focused.id), label: focused.label, kind: focused.kind } : null,
      filter: [...this._renderer.nodes()].some((node) => this._layers.isKindHidden(node.kind)) ? [...new Set([...this._renderer.nodes()].map((node) => node.kind ?? ''))].filter((kind) => !this._layers.isKindHidden(kind)) : null,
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
