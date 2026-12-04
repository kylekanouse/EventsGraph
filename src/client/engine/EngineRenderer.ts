import { AudioListener, Camera, Group, Object3D, Ray, Scene, Vector3, WebGLRenderer } from 'three'
import {
  AxisConstraint, ChangeSet, DeltaResult, IDENTITY_TRANSFORM, LayoutForces, PullTarget, ReferenceItem, WorldTransform, Id, LinkEnd, NodeHandle, NodeState, PickResult, PickTarget, Rgb, SceneActivity, SceneDelta,
  SceneEncoding, SceneEvent, SceneEvents, SceneLink, SceneNode, SceneRenderer, SceneSnapshot, SceneStats, Unsubscribe, linkKey,
  AudioSettings, AudioState, Cue, ConstrainOptions,
} from './scene/SceneRenderer'
import SceneStore, { Applied, NODE_LIVE, Slot, SlotChanges, StoredLink, StoredNode, stateCode } from './scene/SceneStore'
import LayoutClient, { createInlineLayoutPort } from './layout/LayoutClient'
import { DEFAULT_LAYOUT_PARAMS, LayoutParams, LayoutPort, TopologyChange } from './layout/layoutProtocol'
import { placeNodes } from './layout/placement'
import { seeded } from './layout/seeded'
import NodeLayer, { ACTIVE_SCALE } from './render/NodeLayer'
import LinkLayer from './render/LinkLayer'
import LabelLayer, { ScreenProjection } from './render/LabelLayer'
import ReferenceLayer from './render/ReferenceLayer'
import ActivityLayer from './render/ActivityLayer'
import CueScheduler, { Position } from './audio/CueScheduler'
import Synth from './audio/Synth'
import { createDefaultEncoding } from './render/defaultEncoding'
import HoverPresenter from './host/HoverPresenter'

// A change re-energises the layout this much instead of restarting it.
const NUDGE_ALPHA: number = 0.3,
      DELTA_ALPHA: number = 0.1,
      LINK_PICK_RADIUS: number = 1.5,
      INITIAL_CAPACITY: number = 256,
      MAX_REPEATABLE: number = 32,
      STATE_HIDDEN: number = stateCode('hidden'),
      STATE_ACTIVE: number = stateCode('active')

export interface EngineRendererOptions {
  element: HTMLElement
  getScene: () => Scene | undefined
  getCamera?: () => Camera | undefined
  getRenderer?: () => WebGLRenderer | undefined
  getAudioListener?: () => AudioListener | undefined
  createLayoutPort?: () => LayoutPort
  layoutParams?: LayoutParams
  // Same seed, node id and arrival order give the same initial positions.
  placementSeed?: () => string
  now?: () => number
  // The selection halo's colour: the theme's focus role.
  focus?: Rgb
}

class EngineNodeHandle implements NodeHandle {

  constructor(readonly id: Id, private _engine: EngineRenderer) {}

  private get _record() { return this._engine.store.node(this.id) }

  get kind(): string | undefined { return this._record?.kind }

  get label(): string | undefined { return this._record?.label }

  get desc(): string | undefined { return this._record?.desc }

  get url(): string | undefined { return this._record?.url }

  get icon(): string | undefined { return this._record?.icon }

  get val(): number | undefined { return this._record?.val }

  position(out: Vector3 = new Vector3()): Vector3 | null {
    const slot = this._engine.store.slotOf(this.id)
    return (slot === undefined) ? null : this._engine.slotPosition(slot, out)
  }

  radius(): number {
    const slot = this._engine.store.slotOf(this.id)
    return (slot === undefined) ? 0 : this._engine.store.nodeSize[slot]
  }
}

/**
 * EngineRenderer
 *
 * @description SceneRenderer adapter #2: slot store, layout in a worker, instanced node and link layers
 */

export default class EngineRenderer implements SceneRenderer {

  readonly root                 : Group                               = new Group()

  readonly store                : SceneStore

  private _options              : EngineRendererOptions

  private _layout               : LayoutClient

  private _nodeLayer            : NodeLayer

  private _linkLayer            : LinkLayer

  private _labelLayer           : LabelLayer                          = new LabelLayer()

  private _reference            : ReferenceLayer                      = new ReferenceLayer()

  private _cameraPosition       : Vector3                             = new Vector3()

  private _screenPoint          : Vector3                             = new Vector3()

  // Where the camera was when strands were last spread; they follow it while any link has several.
  private _strandCamera         : Vector3 | undefined

  private _activities           : ActivityLayer                       = new ActivityLayer()

  // Built once a listener exists, which needs the page's audio context.
  private _cues                 : CueScheduler | undefined

  private _synth                : Synth | undefined

  private _audio                : AudioSettings                       = { gain: 1, minPriority: 1, background: true }

  // Cues that repeat, by the activity that carried it, so they can be played again where the node is.
  private _repeatable           : Map<Id, { cue: Cue, slot: Slot }>   = new Map()

  private _now                  : () => number

  private _encoding             : SceneEncoding

  private _hoverPresenter       : HoverPresenter

  private _handles              : Map<Id, EngineNodeHandle>           = new Map()

  private _nodeRecords          : WeakMap<StoredNode, Readonly<SceneNode>> = new WeakMap()

  private _linkRecords          : WeakMap<StoredLink, Readonly<SceneLink>> = new WeakMap()

  private _listeners            : { [K in keyof SceneEvents]?: Set<(e: SceneEvents[K]) => void> } = {}

  private _hover                : PickTarget | null                   = null

  private _colorsDirty          : boolean                             = true

  private _positionsDirty       : boolean                             = true

  private _activitiesRejected   : number                              = 0

  private _placementSeed        : () => string

  private _scratch              : Vector3                             = new Vector3()

  private _transform            : WorldTransform                      = IDENTITY_TRANSFORM

  constructor(options: EngineRendererOptions) {

    this._options         = options
    this._placementSeed   = options.placementSeed || ((): string => '')
    this._now             = options.now || ((): number => performance.now())
    this._encoding        = createDefaultEncoding()
    this._nodeLayer       = new NodeLayer({ focus: options.focus })
    this.store            = new SceneStore(this._encoding, INITIAL_CAPACITY)
    this._linkLayer       = new LinkLayer(this.root)
    this._hoverPresenter  = new HoverPresenter((): Object3D => this.root)
    this._layout          = new LayoutClient(
                              (options.createLayoutPort || createInlineLayoutPort)(),
                              INITIAL_CAPACITY,
                              options.layoutParams || DEFAULT_LAYOUT_PARAMS,
                              { onSettled: (): void => { this._emit('settled', { version: this.store.version }) } },
                            )

    this.root.name = 'eg-scene-engine'
    this.root.add(this._reference.group)
    this.root.add(this._nodeLayer.group)
    this.root.add(this._labelLayer.group)
    this._activities.attachTo(this.root)
  }

  get size(): number { return this.store.size }

  /**
   * ########################################################## PRIVATE
   */

  private _emit<K extends keyof SceneEvents>(event: K, payload: SceneEvents[K]): void {
    this._listeners[event]?.forEach((cb) => cb(payload))
  }

  private _event(changes: ChangeSet): SceneEvent {
    return { version: this.store.version, nodes: this.store.size, links: this.store.linkCount, changes }
  }

  // Deltas nudge locally, so only nodes near the change move; snapshots and clears re-run the whole layout.
  private _afterApply({ changes, slots }: Applied, alpha: number, scope: 'global' | 'local'): void {

    const store = this.store,
          layout = this._layout

    layout.ensureCapacity(store.nodeCapacity)

    const added = new Set<Slot>(slots.addedNodes),
          seed = this._placementSeed(),
          placements = placeNodes({
            slots: slots.addedNodes,
            positions: layout.positions,
            isPlaced: (slot: Slot): boolean => store.isLive(slot) && !added.has(slot),
            neighbours: (slot: Slot) => store.neighbourSlots(slot),
            randomFor: (slot: Slot) => seeded(`${seed}\u0000${store.nodeAt(slot)?.id ?? slot}`),
          })

    const change: TopologyChange = {
      removeLinks: slots.removedLinks,
      removeNodes: slots.removedNodes,
      addNodes: slots.addedNodes.map((slot: Slot, i: number) => {
        const [x, y, z] = placements[i]
        layout.place(slot, x, y, z)
        return { slot, x, y, z, charge: store.charge(slot) }
      }),
      addLinks: slots.addedLinks.map((slot: Slot) => ({ slot, source: store.linkSource[slot], target: store.linkTarget[slot], distance: store.distance(slot) })),
      updateNodes: slots.updatedNodes.map((slot: Slot) => ({ slot, charge: store.charge(slot) })),
      updateLinks: slots.updatedLinks.map((slot: Slot) => ({ slot, distance: store.distance(slot) })),
      alpha,
      scope,
    }

    layout.sendTopology(change)

    changes.removedNodes.forEach((id: Id): void => { this._handles.delete(id) })
    this._activities.retireNodes(slots.removedNodes)

    if (this._hover && !this._targetExists(this._hover)) { this.setHover(null) }

    this._colorsDirty = true
    this._positionsDirty = true
    this._labelLayer.invalidate()
  }

  private _targetExists(target: PickTarget): boolean {
    return (target.kind === 'node') ? this.store.slotOf(target.id) !== undefined : this.store.linkSlotOf(target.id) !== undefined
  }

  private _ensureAttached(): void {
    if (this.root.parent) { return }
    try { this._options.getScene()?.add(this.root) } catch { /* the A-Frame scene is not created yet */ }
  }

  private _hoverSlot(): Slot | undefined {
    return (this._hover?.kind === 'node') ? this.store.slotOf(this._hover.id) : undefined
  }

  private _placeLinkLabel(): void {

    if (this._hover?.kind !== 'link') { return }

    const link = this.store.link(this._hover.id)
    if (!link) { return }

    const p = this._layout.positions, s = link.sourceSlot * 3, t = link.targetSlot * 3
    this._hoverPresenter.linkLabel(link.label, (p[s] + p[t]) / 2, (p[s + 1] + p[t + 1]) / 2, (p[s + 2] + p[t + 2]) / 2)
  }

  private _hiddenSlot(slot: Slot): boolean { return this.store.nodeState[slot] === STATE_HIDDEN }

  private _rejectActivity(activity: SceneActivity, reason: string): void {
    this._activitiesRejected++
    this._emit('activityRejected', { activityId: activity.id, reason })
  }

  /**
   * ########################################################## PUBLIC
   */

  // In world coordinates, through the world transform.
  slotPosition(slot: Slot, out: Vector3 = new Vector3()): Vector3 {
    const p = this._layout.positions
    return this.root.localToWorld(out.set(p[slot * 3], p[slot * 3 + 1], p[slot * 3 + 2]))
  }

  applySnapshot(snapshot: SceneSnapshot): void {
    const wasEmpty = this.store.size === 0,
          applied = this.store.applySnapshot(snapshot)
    if (!applied) { return }
    this._afterApply(applied, (wasEmpty || applied.slots.addedNodes.length > this.store.size / 2) ? 1 : NUDGE_ALPHA, 'global')
    this._emit('loaded', this._event(applied.changes))
  }

  applyDelta(delta: SceneDelta): DeltaResult {

    const result = this.store.applyDelta(delta)
    if (!result.ok) { return { ok: false, reason: result.reason } }

    this._afterApply({ changes: result.changes, slots: result.slots as SlotChanges }, DELTA_ALPHA, 'local')
    this._emit('changed', this._event(result.changes))

    return { ok: true, changes: result.changes }
  }

  emitActivity(activity: SceneActivity): void {

    const store = this.store,
          now = this._now(),
          rgb = (array: Float32Array, slot: Slot): Rgb => [array[slot * 3], array[slot * 3 + 1], array[slot * 3 + 2]]

    let source: Slot, target: Slot | undefined, context

    if (activity.source === undefined || activity.target === undefined) {
      if (activity.node === undefined) { this._rejectActivity(activity, 'activity names no link or node'); return }
      const slot = store.slotOf(activity.node)
      if (slot === undefined) { this._rejectActivity(activity, `unknown node ${activity.node}`); return }
      source = slot
      context = { kind: store.nodeAt(slot)?.kind, color: rgb(store.nodeColor, slot), size: store.nodeSize[slot], onNode: true, attrs: store.nodeAt(slot)?.attrs }
    } else {
      const link = store.link(linkKey(activity.source, activity.target))
      if (!link) { this._rejectActivity(activity, `unknown link ${activity.source}→${activity.target}`); return }
      source = link.sourceSlot
      target = link.targetSlot
      context = { kind: store.nodeAt(source)?.kind, color: rgb(store.linkColor, link.slot), size: store.nodeSize[source], onNode: false, attrs: store.nodeAt(source)?.attrs }
    }

    // A hidden node is filtered out by the viewer, not invalid, so its activity is skipped rather than rejected.
    if (this._hiddenSlot(source) || (target !== undefined && this._hiddenSlot(target))) { return }

    const instruction = this._encoding.activity(activity, context)

    this._activities.emit({ source, target, color: instruction.color, radius: instruction.radius, durationMs: instruction.durationMs, shape: instruction.shape }, now)

    if (instruction.cue) {
      this._scheduler()?.offer(instruction.cue, this._worldAt(source), now)
      if (instruction.cue.repeatMs !== undefined) {
        this._repeatable.set(activity.id, { cue: instruction.cue, slot: source })
        if (this._repeatable.size > MAX_REPEATABLE) { this._repeatable.delete(this._repeatable.keys().next().value as Id) }
      }
    }
  }

  private _worldAt(slot: Slot): Position {
    const p = this._layout.positions
    const at = this.root.localToWorld(this._scratch.set(p[slot * 3] || 0, p[slot * 3 + 1] || 0, p[slot * 3 + 2] || 0))
    return [at.x, at.y, at.z]
  }

  private _scheduler(): CueScheduler | undefined {
    if (this._cues) { return this._cues }
    const listener = this._options.getAudioListener?.()
    if (!listener) { return undefined }
    this._synth = new Synth(listener.context, listener.getInput())
    this._cues = new CueScheduler(this._synth)
    this._cues.set(this._audio, this._now())
    return this._cues
  }

  setAudio(settings: AudioSettings): void {
    this._audio = { ...settings }
    this._scheduler()?.set(settings, this._now())
  }

  replayCue(activityId: Id): boolean {
    const held = this._repeatable.get(activityId)
    if (!held || !this.store.nodeAt(held.slot)) { return false }
    const scheduler = this._scheduler()
    if (!scheduler || this._audio.gain <= 0 || held.cue.priority < this._audio.minPriority) { return false }
    scheduler.preview(held.cue, this._worldAt(held.slot))
    return true
  }

  previewCue(cue: Cue): void { this._scheduler()?.preview(cue) }

  resumeAudio(): void {
    const context = this._options.getAudioListener?.()?.context
    if (context && context.state === 'suspended') { void (context as AudioContext).resume() }
    this._scheduler()
  }

  get audioState(): AudioState {
    const context = this._options.getAudioListener?.()?.context
    return !context ? 'unavailable' : context.state === 'running' ? 'running' : 'suspended'
  }

  clear(): void {
    this._activities.clear()
    const applied = this.store.clear()
    this._handles.clear()
    this._afterApply(applied, 0, 'global')
    this._emit('loaded', this._event(applied.changes))
  }

  node(id: Id): NodeHandle | undefined {

    if (this.store.slotOf(id) === undefined) { return undefined }

    let handle = this._handles.get(id)
    if (!handle) {
      handle = new EngineNodeHandle(id, this)
      this._handles.set(id, handle)
    }

    return handle
  }

  *nodes(filter?: { kinds?: ReadonlySet<string> }): Iterable<NodeHandle> {
    for (const id of [...this.store.ids()]) {
      if (filter?.kinds) {
        const kind = this.store.node(id)?.kind
        if (!kind || !filter.kinds.has(kind)) { continue }
      }
      const handle = this.node(id)
      if (handle) { yield handle }
    }
  }

  neighbours(id: Id): Iterable<Id> { return [...this.store.neighbours(id)] }

  // The store replaces a record on every upsert, so a copy keyed by the stored record is made once per change, not
  // once per read.
  record(id: Id): Readonly<SceneNode> | undefined {
    const stored = this.store.node(id)
    if (!stored) { return undefined }
    let node = this._nodeRecords.get(stored)
    if (!node) {
      const copy: Partial<StoredNode> = { ...stored }
      delete copy.slot
      node = Object.freeze(copy as SceneNode)
      this._nodeRecords.set(stored, node)
    }
    return node
  }

  linkRecord(source: Id, target: Id): Readonly<SceneLink> | undefined {
    const stored = this.store.link(linkKey(source, target))
    return stored ? this._linkOf(stored) : undefined
  }

  links(id: Id): Iterable<LinkEnd> {
    const slot = this.store.slotOf(id)
    if (slot === undefined) { return [] }
    const out: LinkEnd[] = []
    for (const linkSlot of this.store.linkSlotsOf(slot)) {
      const stored = this.store.linkAt(linkSlot)
      if (stored) { out.push({ link: this._linkOf(stored), direction: stored.source === id ? 'out' : 'in' }) }
    }
    return out
  }

  private _linkOf(stored: StoredLink): Readonly<SceneLink> {
    let link = this._linkRecords.get(stored)
    if (!link) {
      const copy: Partial<StoredLink> = { ...stored }
      delete copy.key; delete copy.slot; delete copy.sourceSlot; delete copy.targetSlot
      link = Object.freeze(copy as SceneLink)
      this._linkRecords.set(stored, link)
    }
    return link
  }

  // A node's quad always faces the camera, so to the pointer it is a sphere of the node's radius. The ray is taken
  // into the scene's own coordinates, and distances are given back in the world's.
  pick(worldRay: Ray): PickResult {
    this.root.updateMatrixWorld()
    const ray = worldRay.clone().applyMatrix4(this.root.matrixWorld.clone().invert())
    const found = this._pickLocal(ray)
    return found ? { ...found, distance: found.distance * this._transform.scale } : null
  }

  pickPlane(worldRay: Ray, plane: { axis: 'x' | 'y' | 'z', at: number }): [number, number, number] | undefined {
    this.root.updateMatrixWorld()
    const ray = worldRay.clone().applyMatrix4(this.root.matrixWorld.clone().invert())
    const i = ['x', 'y', 'z'].indexOf(plane.axis)
    const o = ray.origin.toArray(), d = ray.direction.toArray()
    if (Math.abs(d[i]) < 1e-9) { return undefined }
    const t = (plane.at - o[i]) / d[i]
    if (t < 0) { return undefined }
    return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t]
  }

  private _pickLocal(ray: Ray): PickResult {

    const store = this.store,
          p = this._layout.positions,
          o = ray.origin,
          d = ray.direction

    let bestSlot = -1, bestT = Infinity

    for (let slot = 0; slot < store.nodeHighWater; slot++) {

      if (!(store.nodeFlags[slot] & NODE_LIVE) || store.nodeState[slot] === STATE_HIDDEN) { continue }

      const r = store.nodeSize[slot] * (store.nodeState[slot] === STATE_ACTIVE ? ACTIVE_SCALE : 1),
            ox = p[slot * 3] - o.x, oy = p[slot * 3 + 1] - o.y, oz = p[slot * 3 + 2] - o.z,
            tca = ox * d.x + oy * d.y + oz * d.z,
            d2 = ox * ox + oy * oy + oz * oz - tca * tca

      if (d2 > r * r) { continue }

      const thc = Math.sqrt(r * r - d2)
      let t = tca - thc
      if (t < 0) { t = tca + thc }
      if (t < 0 || t >= bestT) { continue }

      bestT = t
      bestSlot = slot
    }

    if (bestSlot >= 0) {
      const node = store.nodeAt(bestSlot)
      if (node) { return { kind: 'node', id: node.id, distance: bestT } }
    }

    const start = this._scratch, end = new Vector3(), onRay = new Vector3()
    let best: PickResult = null

    for (const slot of store.linkSlots()) {
      if (store.linkHidden[slot] || this._hiddenSlot(store.linkSource[slot]) || this._hiddenSlot(store.linkTarget[slot])) { continue }
      const s = store.linkSource[slot] * 3, t = store.linkTarget[slot] * 3
      start.set(p[s], p[s + 1], p[s + 2])
      end.set(p[t], p[t + 1], p[t + 2])
      if (ray.distanceSqToSegment(start, end, onRay) > LINK_PICK_RADIUS * LINK_PICK_RADIUS) { continue }
      const distance = onRay.distanceTo(o)
      if (!best || distance < best.distance) {
        const link = store.linkAt(slot)
        if (link) { best = { kind: 'link', id: link.key, ends: { source: link.source, target: link.target }, distance } }
      }
    }

    return best
  }

  setNodeState(id: Id, state: NodeState): void {
    if (this.store.setState(id, state) !== undefined) {
      this._colorsDirty = true
      this._positionsDirty = true
      this._labelLayer.invalidate()
    }
  }

  setLinkHidden(source: Id, target: Id, hidden: boolean | ReadonlyArray<boolean>): void {
    if (this.store.setLinkHidden(linkKey(source, target), hidden)) {
      this._positionsDirty = true
      this._colorsDirty = true
    }
  }

  setLinkOpacity(source: Id, target: Id, opacity: number | ReadonlyArray<number>): void {
    if (this.store.setLinkOpacity(linkKey(source, target), opacity)) { this._colorsDirty = true }
  }

  setHover(target: PickTarget | null): void {

    const valid = !!target && this._targetExists(target),
          next = valid ? target : null

    this._hover = next
    this._colorsDirty = true
    this._labelLayer.invalidate()

    if (next?.kind === 'link') {
      this._placeLinkLabel()
    } else {
      this._hoverPresenter.linkLabel(undefined)
    }
  }

  setEncoding(encoding: SceneEncoding): void {

    this._encoding = encoding

    const forces = this.store.setEncoder(encoding)

    if (forces.nodes.length || forces.links.length) {
      this._layout.sendTopology({
        updateNodes: forces.nodes.map((slot: Slot) => ({ slot, charge: this.store.charge(slot) })),
        updateLinks: forces.links.map((slot: Slot) => ({ slot, distance: this.store.distance(slot) })),
        alpha: NUDGE_ALPHA,
        scope: 'global',
      })
    }

    this._colorsDirty = true
    this._positionsDirty = true
    this._labelLayer.invalidate()
  }

  pin(id: Id): void {
    const slot = this.store.slotOf(id)
    if (slot === undefined) { return }
    const p = this._layout.positions
    this._layout.constrain(slot, { x: p[slot * 3], y: p[slot * 3 + 1], z: p[slot * 3 + 2] })
  }

  constrain(id: Id, axes: AxisConstraint, options?: ConstrainOptions): void {
    const slot = this.store.slotOf(id)
    if (slot === undefined) { return }
    this._layout.constrain(slot, axes, options?.travelMs)
    this._positionsDirty = true
  }

  unpin(id: Id): void {
    const slot = this.store.slotOf(id)
    if (slot !== undefined) { this._layout.constrain(slot, {}) }
  }

  pull(id: Id, target: PullTarget | undefined): void {
    const slot = this.store.slotOf(id)
    if (slot !== undefined) { this._layout.pull(slot, target) }
  }

  setForces(forces: LayoutForces): void { this._layout.setForces(forces) }

  setReference(items: ReferenceItem[], group?: string): void { this._reference.set(items, group) }

  get worldTransform(): WorldTransform { return this._transform }

  setWorldTransform(transform: WorldTransform): void {
    this._transform = transform
    this.root.position.set(...transform.position)
    this.root.rotation.set(0, transform.yaw, 0)
    this.root.scale.setScalar(transform.scale)
    this.root.updateMatrixWorld(true)
    this._labelLayer.invalidate()
  }

  on<K extends keyof SceneEvents>(event: K, cb: (e: SceneEvents[K]) => void): Unsubscribe {

    let listeners = this._listeners[event] as Set<(e: SceneEvents[K]) => void> | undefined
    if (!listeners) {
      listeners = new Set()
      ;(this._listeners as any)[event] = listeners
    }

    listeners.add(cb)

    return (): void => { listeners?.delete(cb) }
  }

  private _screen(camera: Camera): ScreenProjection {
    const aspect = (camera as Camera & { aspect?: number }).aspect ?? 1
    return (x, y, z) => {
      const point = this.root.localToWorld(this._screenPoint.set(x, y, z)).project(camera)
      return point.z < -1 || point.z > 1 ? undefined : [point.x * aspect, point.y]
    }
  }

  tick(timeMs: number, _deltaMs: number): void {

    this._ensureAttached()

    const moved = this._layout.sample(this.store.nodeHighWater),
          positions = this._layout.positions,
          camera = this._options.getCamera?.()

    const cameraHere = camera ? this.root.worldToLocal(camera.getWorldPosition(this._cameraPosition)) : undefined
    this._labelLayer.sync(this.store, positions, this._hoverSlot(), cameraHere, timeMs, camera ? this._screen(camera) : undefined)
    this._reference.sync(cameraHere)
    this._activities.sync(positions, this._now())
    this._cues?.tick(this._now())

    // Positional audio is heard from the listener's position, so the listener has to ride on the camera.
    const listener = this._options.getAudioListener?.()
    if (listener && camera && !listener.parent) { camera.add(listener) }

    const strandsFollow = this.store.strandStride > 1 && !!cameraHere && !this._strandCamera?.equals(cameraHere)

    if (!moved && !this._colorsDirty && !this._positionsDirty) {
      if (strandsFollow) { this._syncLinks(positions, cameraHere) }
      return
    }

    this._nodeLayer.sync(this.store, positions, this._hoverSlot(), this._colorsDirty)
    this._syncLinks(positions, cameraHere)

    if (moved) { this._placeLinkLabel() }

    this._colorsDirty = false
    this._positionsDirty = false
  }

  private _syncLinks(positions: Float32Array, camera: Vector3 | undefined): void {
    this._linkLayer.sync(this.store, positions, this._colorsDirty, camera)
    this._strandCamera = camera ? (this._strandCamera ?? new Vector3()).copy(camera) : undefined
  }

  stats(): SceneStats {
    return {
      nodes: this.store.size,
      links: this.store.linkCount,
      drawCalls: this._options.getRenderer?.()?.info.render.calls,
      referenceDrawCalls: this._reference.drawCalls,
      activitiesRejected: this._activitiesRejected,
      layoutMsPerTick: this._layout.msPerTick,
      activitiesInFlight: this._activities.counts.inFlight,
      activitiesDropped: this._activities.counts.dropped,
    }
  }

  dispose(): void {
    this._listeners = {}
    this._layout.dispose()
    this._nodeLayer.dispose()
    this._linkLayer.dispose()
    this._labelLayer.dispose()
    this._reference.dispose()
    this._activities.dispose()
    this._cues?.dispose()
    this._synth?.dispose()
    this._repeatable.clear()
    this._hoverPresenter.dispose()
    this.root.removeFromParent()
  }
}
