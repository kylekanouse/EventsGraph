/// <reference path='../../types/index.d.ts' />
import ForceGraphVR, { ForceGraphVRInstance } from "3d-force-graph-vr"
import SpriteText from "three-spritetext"
import { AudioListener, Mesh, Object3D, Ray, Raycaster, Scene, Vector3, WebGLRenderer } from "three"
import { createGraphDataObject } from "../../../server/lib/Utils"
import { createLinkLabel, getActiveMaterial, getDimmedMaterial, getIcon3D } from "../../lib/Utils"
import Sound from "../../lib/Sound"
import {
  ChangeSet, DeltaResult, FeedPosition, Id, NodeHandle, NodeState, PickResult, PickTarget, SceneActivity, SceneDelta,
  SceneEncoding, SceneEvent, SceneEvents, SceneLink, SceneNode, SceneRenderer, SceneSnapshot, SceneStats, Unsubscribe,
  emptyChangeSet, linkKey,
} from "../scene/SceneRenderer"
import { validateDelta } from "../../../contract"

const coolDownTicks           : number                = 5000,
      cooldownTime            : number                = 15000,
      d3AlphaMin              : number                = 0.001,
      eventTypeColors         : Map<string, string>   = new Map([['user', 'green'], ['service', 'red']]),
      linkAutoColorBy         : string                = 'val',
      linkParticleSpeed       : number                = 0.01,
      linkParticleResolution  : number                = 100,
      linkParticleWidth       : number                = 4,
      linkOpacity             : number                = 0.3,
      linkWidth               : number                = 0.8,
      linkPickRadius          : number                = 1.5,
      nodeAutoColorBy         : string                = 'group',
      nodeValue               : string                = 'val',
      nodeRelationSize        : number                = 3,
      defaultNodeRadius       : number                = 10,
      activeScale             : number                = 1.3,
      activitySoundUrl        : string                = './assets/audio/bee_buzz.ogg',
      digestDelayMs           : number                = 5

type LibNode = {
  id: Id
  label?: string
  type?: string
  group?: number | string
  val?: number
  color?: string
  icon?: string
  desc?: string
  url?: string
  x?: number
  y?: number
  z?: number
  __threeObj?: Object3D
}

type LibLink = {
  source: Id | LibNode
  target: Id | LibNode
  label?: string
  type?: string
  val?: number
  __lineObj?: Object3D
}

type QueuedEvent = { name: 'loaded' | 'changed', version: number, changes: ChangeSet }

export interface LegacyForceGraphRendererOptions {
  element: HTMLElement
  getScene: () => Scene
  getRenderer?: () => WebGLRenderer | undefined
  getAudioListener?: () => AudioListener | undefined
}

const toLibNode = (node: SceneNode, into: LibNode = { id: node.id }): LibNode => {
  into.label = node.label
  into.type = node.kind
  into.group = node.group
  into.val = node.val
  // nodeAutoColorBy fills color only where it is unset, so an upsert without one keeps the assigned colour.
  if (node.color !== undefined) { into.color = node.color }
  into.icon = node.icon
  into.desc = node.desc
  into.url = node.url
  return into
}

const toLibLink = (link: SceneLink, into?: LibLink): LibLink => {
  const out: LibLink = into || { source: link.source, target: link.target }
  out.label = link.label
  out.type = link.kind
  out.val = link.val
  return out
}

const endpointId = (endpoint: Id | LibNode): Id => (typeof endpoint === 'object') ? endpoint.id : endpoint

const endpointNode = (endpoint: Id | LibNode): LibNode | undefined => (typeof endpoint === 'object') ? endpoint : undefined

class LegacyNodeHandle implements NodeHandle {

  constructor(readonly id: Id, private _data: () => LibNode | undefined) {}

  get kind(): string | undefined { return this._data()?.type }

  get label(): string | undefined { return this._data()?.label }

  get desc(): string | undefined { return this._data()?.desc }

  get url(): string | undefined { return this._data()?.url }

  get icon(): string | undefined { return this._data()?.icon }

  get val(): number | undefined { return this._data()?.val }

  position(out: Vector3 = new Vector3()): Vector3 | null {
    const data = this._data()
    if (!data || data.x === undefined) { return null }
    return out.set(data.x, data.y || 0, data.z || 0)
  }

  radius(): number {
    const geometry = (this._data()?.__threeObj as Mesh | undefined)?.geometry
    if (!geometry) { return defaultNodeRadius }
    if (!geometry.boundingSphere) { geometry.computeBoundingSphere() }
    return geometry.boundingSphere?.radius || defaultNodeRadius
  }
}

/**
 * LegacyForceGraphRenderer
 *
 * @description SceneRenderer adapter over 3d-force-graph-vr; the library's objects stay inside this class
 */

export default class LegacyForceGraphRenderer implements SceneRenderer {

  private _forceGraph               : ForceGraphVRInstance

  private _options                  : LegacyForceGraphRendererOptions

  private _nodes                    : Map<Id, LibNode>                      = new Map()

  private _links                    : Map<Id, LibLink>                      = new Map()

  private _adjacency                : Map<Id, Set<Id>>                      = new Map()

  private _handles                  : Map<Id, LegacyNodeHandle>             = new Map()

  private _states                   : Map<Id, NodeState>                    = new Map()

  private _hover                    : PickTarget | null                     = null

  private _objectIds                : WeakMap<Object3D, Id>                 = new WeakMap()

  private _pickTargets              : Object3D[]                            = []

  private _linkVisibilityQueued     : boolean                               = false

  private _pickTargetsDirty         : boolean                               = true

  private _raycaster                : Raycaster                             = new Raycaster()

  private _linkLabel                : SpriteText | undefined

  private _audioAnchor              : Object3D | undefined

  private _tooltips                 : Element[] | undefined

  private _version                  : number                                = 0

  private _queue                    : QueuedEvent[]                         = []

  private _digestTimer              : ReturnType<typeof setTimeout> | undefined

  private _listeners                : { [K in keyof SceneEvents]?: Set<(e: SceneEvents[K]) => void> } = {}

  private _activitiesRejected       : number                                = 0

  private _lastSeq                  : Map<string, number>                   = new Map()

  constructor(options: LegacyForceGraphRendererOptions) {

    this._options       = options
    this._forceGraph    = new ForceGraphVR(options.element)

    this._init()
  }

  get size(): number { return this._nodes.size }

  /**
   * ########################################################## PRIVATE
   */

  // No hover, click or label props are set: the library only raycasts when one is, and picking goes through pick().
  private _init(): void {

    this._forceGraph
      .cooldownTicks(coolDownTicks)
      .cooldownTime(cooldownTime)
      .d3AlphaMin(d3AlphaMin)
      .nodeVal(nodeValue)
      .nodeAutoColorBy(nodeAutoColorBy)
      .nodeRelSize(nodeRelationSize)
      .linkAutoColorBy(linkAutoColorBy)
      .linkOpacity(linkOpacity)
      .linkWidth(linkWidth)
      .linkDirectionalParticleSpeed(linkParticleSpeed)
      .linkDirectionalParticleResolution(linkParticleResolution)
      .linkDirectionalParticleColor((link: any) => eventTypeColors.get(link.source?.type) || '')
      .linkDirectionalParticleWidth(linkParticleWidth)
      .linkVisibility((link: object): boolean => !this._linkHidden(link as LibLink))
      .nodeThreeObject((obj: object): Object3D => {
        const node = obj as LibNode
        return getIcon3D(node.icon, node.val, node.color)
      })
      .onEngineStop((): void => { this._emit('settled', { version: this._version }) })
  }

  private _emit<K extends keyof SceneEvents>(event: K, payload: SceneEvents[K]): void {
    this._listeners[event]?.forEach((cb) => cb(payload))
  }

  private _commit(name: 'loaded' | 'changed', changes: ChangeSet): void {

    this._version++
    this._rebuildAdjacency()
    this._pickTargetsDirty = true

    this._forceGraph.graphData({ nodes: [...this._nodes.values()], links: [...this._links.values()] } as any)

    this._queue.push({ name, version: this._version, changes })

    // The library assigns __threeObj and resolves link endpoints after graphData() returns.
    if (this._digestTimer === undefined) {
      this._digestTimer = setTimeout((): void => { this._onDigested() }, digestDelayMs)
    }
  }

  private _onDigested(): void {

    this._digestTimer = undefined
    this._pickTargetsDirty = true

    this._states.forEach((state: NodeState, id: Id): void => { this._applyVisual(id, state) })

    const queue = this._queue
    this._queue = []

    queue.forEach((queued: QueuedEvent): void => {
      const event: SceneEvent = { version: queued.version, nodes: this._nodes.size, links: this._links.size, changes: queued.changes }
      this._emit(queued.name, event)
    })
  }

  private _rebuildAdjacency(): void {

    this._adjacency.clear()

    this._links.forEach((link: LibLink): void => {
      const source = endpointId(link.source),
            target = endpointId(link.target)
      if (!this._adjacency.has(source)) { this._adjacency.set(source, new Set()) }
      if (!this._adjacency.has(target)) { this._adjacency.set(target, new Set()) }
      this._adjacency.get(source)?.add(target)
      this._adjacency.get(target)?.add(source)
    })
  }

  private _removeNode(id: Id, changes: ChangeSet): void {

    if (!this._nodes.delete(id)) { return }

    changes.removedNodes.push(id)
    this._states.delete(id)
    this._handles.delete(id)

    if (this._hover?.kind === 'node' && this._hover.id === id) { this.setHover(null) }

    this._links.forEach((link: LibLink, key: Id): void => {
      if (endpointId(link.source) === id || endpointId(link.target) === id) {
        this._removeLink(key, changes)
      }
    })
  }

  private _removeLink(key: Id, changes: ChangeSet): void {

    if (!this._links.delete(key)) { return }

    changes.removedLinks.push(key)

    if (this._hover?.kind === 'link' && this._hover.id === key) { this.setHover(null) }
  }

  private _refreshPickTargets(): void {

    if (!this._pickTargetsDirty) { return }

    this._pickTargets = []
    this._objectIds = new WeakMap()

    let complete = true

    this._nodes.forEach((node: LibNode, id: Id): void => {
      if (!node.__threeObj) { complete = false; return }
      this._pickTargets.push(node.__threeObj)
      this._objectIds.set(node.__threeObj, id)
    })

    this._pickTargetsDirty = !complete
  }

  private _linkHidden(link: LibLink): boolean {
    return this._states.get(endpointId(link.source)) === 'hidden' || this._states.get(endpointId(link.target)) === 'hidden'
  }

  // The library redraws links only when the accessor itself changes, so a fresh one is set once per batch of changes.
  private _queueLinkVisibility(): void {
    if (this._linkVisibilityQueued) { return }
    this._linkVisibilityQueued = true
    queueMicrotask((): void => {
      this._linkVisibilityQueued = false
      this._forceGraph.linkVisibility((link: object): boolean => !this._linkHidden(link as LibLink))
    })
  }

  private _applyVisual(id: Id, state: NodeState): void {

    const obj = this._nodes.get(id)?.__threeObj
    if (!obj) { return }

    obj.visible = state !== 'hidden'
    obj.scale.setScalar(state === 'active' ? activeScale : 1)

    obj.traverse((child: any): void => {
      if (!child.isMesh || !child.material) { return }

      const base = child.userData.baseMaterial || child.material

      if (state === 'active' || state === 'dimmed') {
        child.userData.baseMaterial = base
        child.material = (state === 'active') ? getActiveMaterial(base) : getDimmedMaterial(base)
      } else if (child.userData.baseMaterial) {
        child.material = child.userData.baseMaterial
        delete child.userData.baseMaterial
      }
    })
  }

  private _getTooltips(): Element[] {

    if (!this._tooltips || this._tooltips.length < 2) {
      const camera = this._options.element.querySelector('[camera]')
      this._tooltips = camera ? Array.from(camera.querySelectorAll(':scope > a-text')).slice(0, 2) : []
    }

    return this._tooltips
  }

  private _showTooltip(node: LibNode | undefined): void {
    const [label, desc] = this._getTooltips()
    label?.setAttribute('value', node?.label || '')
    desc?.setAttribute('value', node?.desc || '')
  }

  // One label is reused: disposing the scene's only sprite frees the sprite shader, and recompiling it on the next hover stalls the frame.
  private _showLinkLabel(link: LibLink | undefined): void {

    const source = link && endpointNode(link.source),
          target = link && endpointNode(link.target)

    if (!link?.label || !source || !target) {
      if (this._linkLabel) { this._linkLabel.visible = false }
      return
    }

    if (!this._linkLabel) {
      this._linkLabel = createLinkLabel(link.label)
      this._options.getScene().add(this._linkLabel)
    } else if (this._linkLabel.text !== link.label) {
      this._linkLabel.text = link.label
    }

    this._linkLabel.position.set(
      ((source.x || 0) + (target.x || 0)) / 2,
      ((source.y || 0) + (target.y || 0)) / 2,
      ((source.z || 0) + (target.z || 0)) / 2,
    )
    this._linkLabel.visible = true
  }

  // Sound attaches its audio as a child of its source; a child on the library's link object breaks the library's next link update.
  private _playActivitySound(link: LibLink): void {

    const listener = this._options.getAudioListener?.()
    const source = endpointNode(link.source), target = endpointNode(link.target)

    if (!listener || !source || !target) { return }

    if (!this._audioAnchor) {
      this._audioAnchor = new Object3D()
      this._options.getScene().add(this._audioAnchor)
    }

    this._audioAnchor.position.set(
      ((source.x || 0) + (target.x || 0)) / 2,
      ((source.y || 0) + (target.y || 0)) / 2,
      ((source.z || 0) + (target.z || 0)) / 2,
    )

    new Sound(activitySoundUrl, listener, this._audioAnchor).play()
  }

  // True when the message is at or below the last seq applied for its feed; otherwise records its seq.
  private _staleOrAdvance(position: FeedPosition): boolean {
    if (position.feed === undefined || position.seq === undefined) { return false }
    const last = this._lastSeq.get(position.feed)
    if (last !== undefined && position.seq <= last) { return true }
    this._lastSeq.set(position.feed, position.seq)
    return false
  }

  private _rejectActivity(activity: SceneActivity, reason: string): void {
    this._activitiesRejected++
    this._emit('activityRejected', { activityId: activity.id, reason })
  }

  /**
   * ########################################################## PUBLIC
   */

  applySnapshot(snapshot: SceneSnapshot): void {

    if (this._staleOrAdvance(snapshot)) { return }

    const changes: ChangeSet = emptyChangeSet(),
          nodes: Map<Id, LibNode> = new Map(),
          links: Map<Id, LibLink> = new Map()

    snapshot.nodes.forEach((node: SceneNode): void => {
      const existing = this._nodes.get(node.id)
      nodes.set(node.id, toLibNode(node, existing))
      ;(existing ? changes.updatedNodes : changes.addedNodes).push(node.id)
    })

    snapshot.links.forEach((link: SceneLink): void => {
      if (!nodes.has(link.source) || !nodes.has(link.target)) { return }
      const key = linkKey(link.source, link.target),
            existing = this._links.get(key)
      links.set(key, toLibLink(link, existing))
      ;(existing ? changes.updatedLinks : changes.addedLinks).push(key)
    })

    this._nodes.forEach((_node: LibNode, id: Id): void => {
      if (!nodes.has(id)) {
        changes.removedNodes.push(id)
        this._states.delete(id)
        this._handles.delete(id)
      }
    })

    this._links.forEach((_link: LibLink, key: Id): void => {
      if (!links.has(key)) { changes.removedLinks.push(key) }
    })

    this._nodes = nodes
    this._links = links

    if (this._hover && !(this._hover.kind === 'node' ? nodes.has(this._hover.id) : links.has(this._hover.id))) {
      this.setHover(null)
    }

    this._commit('loaded', changes)
  }

  applyDelta(delta: SceneDelta): DeltaResult {

    const last = (delta.feed === undefined) ? undefined : this._lastSeq.get(delta.feed)
    if (delta.seq !== undefined && last !== undefined && delta.seq <= last) {
      return { ok: false, reason: `stale delta: seq ${delta.seq} is not after ${last} on feed ${delta.feed}` }
    }

    const reason = validateDelta(delta, (id: Id): boolean => this._nodes.has(id))

    if (reason) { return { ok: false, reason } }

    this._staleOrAdvance(delta)

    const changes: ChangeSet = emptyChangeSet()

    ;(delta.removeNodes || []).forEach((id: Id): void => { this._removeNode(id, changes) })

    ;(delta.removeLinks || []).forEach(({ source, target }): void => { this._removeLink(linkKey(source, target), changes) })

    ;(delta.upsertNodes || []).forEach((node: SceneNode): void => {
      const existing = this._nodes.get(node.id)
      this._nodes.set(node.id, toLibNode(node, existing))
      ;(existing ? changes.updatedNodes : changes.addedNodes).push(node.id)
    })

    ;(delta.upsertLinks || []).forEach((link: SceneLink): void => {
      const key = linkKey(link.source, link.target),
            existing = this._links.get(key)
      this._links.set(key, toLibLink(link, existing))
      ;(existing ? changes.updatedLinks : changes.addedLinks).push(key)
    })

    this._commit('changed', changes)

    return { ok: true, changes }
  }

  emitActivity(activity: SceneActivity): void {

    if (activity.source === undefined || activity.target === undefined) {
      this._rejectActivity(activity, (activity.node !== undefined) ? 'node activities are not supported by this renderer' : 'activity names no link')
      return
    }

    const link = this._links.get(linkKey(activity.source, activity.target))

    if (!link) {
      this._rejectActivity(activity, `unknown link ${activity.source}→${activity.target}`)
      return
    }

    if (this._linkHidden(link)) { return }

    this._forceGraph.emitParticle(link as object)
    this._playActivitySound(link)
  }

  clear(): void {

    const changes: ChangeSet = emptyChangeSet()

    this._nodes.forEach((_node: LibNode, id: Id): void => { changes.removedNodes.push(id) })
    this._links.forEach((_link: LibLink, key: Id): void => { changes.removedLinks.push(key) })

    this.setHover(null)
    this._lastSeq.clear()
    this._nodes.clear()
    this._links.clear()
    this._states.clear()
    this._handles.clear()

    this._version++
    this._rebuildAdjacency()
    this._pickTargetsDirty = true
    this._forceGraph.graphData(createGraphDataObject() as any)
    this._forceGraph.refresh()

    this._queue.push({ name: 'loaded', version: this._version, changes })
    if (this._digestTimer === undefined) {
      this._digestTimer = setTimeout((): void => { this._onDigested() }, digestDelayMs)
    }
  }

  node(id: Id): NodeHandle | undefined {

    if (!this._nodes.has(id)) { return undefined }

    let handle = this._handles.get(id)
    if (!handle) {
      handle = new LegacyNodeHandle(id, (): LibNode | undefined => this._nodes.get(id))
      this._handles.set(id, handle)
    }

    return handle
  }

  *nodes(filter?: { kinds?: ReadonlySet<string> }): Iterable<NodeHandle> {
    for (const [id, node] of this._nodes) {
      if (filter?.kinds && (!node.type || !filter.kinds.has(node.type))) { continue }
      const handle = this.node(id)
      if (handle) { yield handle }
    }
  }

  neighbours(id: Id): Iterable<Id> {
    return this._adjacency.get(id) || []
  }

  pick(ray: Ray): PickResult {

    this._refreshPickTargets()
    this._raycaster.ray.copy(ray)

    const hits = this._raycaster.intersectObjects(this._pickTargets, false)

    for (const hit of hits) {
      const id = this._objectIds.get(hit.object)
      if (id !== undefined && this._states.get(id) !== 'hidden') {
        return { kind: 'node', id, distance: hit.distance }
      }
    }

    const start = new Vector3(), end = new Vector3(), onRay = new Vector3()
    let best: PickResult = null

    this._links.forEach((link: LibLink, key: Id): void => {
      const source = endpointNode(link.source), target = endpointNode(link.target)
      if (!source || !target || source.x === undefined || target.x === undefined || this._linkHidden(link)) { return }

      start.set(source.x, source.y || 0, source.z || 0)
      end.set(target.x, target.y || 0, target.z || 0)

      if (ray.distanceSqToSegment(start, end, onRay) > linkPickRadius * linkPickRadius) { return }

      const distance = onRay.distanceTo(ray.origin)
      if (!best || distance < best.distance) { best = { kind: 'link', id: key, distance } }
    })

    return best
  }

  setNodeState(id: Id, state: NodeState): void {

    if (!this._nodes.has(id)) { return }

    if ((this._states.get(id) === 'hidden') !== (state === 'hidden')) { this._queueLinkVisibility() }

    if (state === 'default') {
      this._states.delete(id)
    } else {
      this._states.set(id, state)
    }

    this._applyVisual(id, state)
  }

  setHover(target: PickTarget | null): void {

    const node = (target?.kind === 'node') ? this._nodes.get(target.id) : undefined,
          link = (target?.kind === 'link') ? this._links.get(target.id) : undefined

    this._hover = (node || link) ? target : null

    this._showTooltip(node)
    this._showLinkLabel(link)
  }

  // The library's custom node objects bypass its colour and size accessors (assessment E1); encodings apply on the engine only.
  setEncoding(_encoding: SceneEncoding): void {}

  pin(id: Id): void {
    const node = this._nodes.get(id) as (LibNode & { fx?: number, fy?: number, fz?: number }) | undefined
    if (!node || node.x === undefined) { return }
    node.fx = node.x; node.fy = node.y; node.fz = node.z
  }

  unpin(id: Id): void {
    const node = this._nodes.get(id) as (LibNode & { fx?: number, fy?: number, fz?: number }) | undefined
    if (!node) { return }
    delete node.fx; delete node.fy; delete node.fz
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

  tick(_timeMs: number, _deltaMs: number): void {}

  stats(): SceneStats {
    return {
      nodes: this._nodes.size,
      links: this._links.size,
      drawCalls: this._options.getRenderer?.()?.info.render.calls,
      activitiesRejected: this._activitiesRejected,
    }
  }

  dispose(): void {
    if (this._digestTimer !== undefined) { clearTimeout(this._digestTimer) }
    this._digestTimer = undefined
    this._queue = []
    this._listeners = {}
    this._linkLabel?.removeFromParent()
    this._audioAnchor?.removeFromParent()
    this._forceGraph._destructor()
  }
}
