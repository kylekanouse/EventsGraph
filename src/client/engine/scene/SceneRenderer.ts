import { Ray, Vector3 } from 'three'
import { Activity, Link, Node } from '../../../contract'

import type { AxisConstraint, LayoutForces, PullTarget } from '../layout/layoutProtocol'

export type { AxisConstraint, LayoutForces, PullTarget }

export type Id = string

// travelMs: the node moves to its new place over this long instead of at once, for a change the viewer asked for.
export interface ConstrainOptions {
  travelMs?: number
}

// Where the whole scene sits in the room: a headset moves, turns and scales it; on a desktop it stays put.
export interface WorldTransform {
  position: [number, number, number]
  yaw: number
  scale: number
}

// Geometry in the scene's coordinates that is not data. `distance` shows it only while the camera is that far from
// its centre.
export type ReferenceItem = { id: string, visible?: boolean, distance?: [number, number] } & (
  // Pairs of points, each pair one segment. `dash`: dash and gap lengths in scene units.
  // `facing`: lines or fills on a sphere about this centre fade out where they turn away from the camera.
  | { kind: 'lines', segments: Float32Array, color: Rgb, opacity: number, facing?: [number, number, number], dash?: [number, number] }
  // Triples of points, each triple one triangle.
  | { kind: 'fill', triangles: Float32Array, color: Rgb, opacity: number, facing?: [number, number, number] }
  // A sphere's radius, or a horizontal plane's width and depth.
  | { kind: 'surface', shape: 'sphere' | 'plane', centre: [number, number, number], size: [number] | [number, number], color: Rgb, opacity: number }
  | { kind: 'labels', labels: Array<{ text: string, position: [number, number, number] }>, color?: string }
  // A picture lying flat, its width along x and depth along z; `url` is a same-origin path.
  | { kind: 'image', url: string, centre: [number, number, number], size: [number, number], opacity: number }
)

export const IDENTITY_TRANSFORM: WorldTransform = { position: [0, 0, 0], yaw: 0, scale: 1 }

export type NodeState = 'default' | 'active' | 'dimmed' | 'hidden'

// The scene conforms to the published contract: its nodes and links are the contract's.
export type SceneNode = Node

export type SceneLink = Link

// A message from a feed carries a seq that increases per feed; anything at or below the last applied seq is stale.
export interface FeedPosition {
  feed?: string
  seq?: number
}

export interface SceneSnapshot extends FeedPosition {
  nodes: SceneNode[]
  links: SceneLink[]
}

export interface SceneDelta extends FeedPosition {
  upsertNodes?: SceneNode[]
  removeNodes?: Id[]
  upsertLinks?: SceneLink[]
  removeLinks?: Array<{ source: Id, target: Id }>
}

// The scene never reads an activity's instant, and draws one without a kind in the default way.
export type SceneActivity = Omit<Activity, 'at' | 'kind'> & { kind?: string }

export interface ChangeSet {
  addedNodes: Id[]
  removedNodes: Id[]
  updatedNodes: Id[]
  addedLinks: Id[]
  removedLinks: Id[]
  updatedLinks: Id[]
}

export type DeltaResult = { ok: true, changes: ChangeSet } | { ok: false, reason: string }

export type Rgb = [number, number, number]

// A ring drawn inside the node's edge; the style is a second cue, so colour is never the only one.
export interface Outline {
  color: Rgb
  style: 'single' | 'double' | 'dashed'
}

export interface NodeInstruction {
  size: number
  color: Rgb
  icon?: string
  // Many-body strength for this node; the layout's default when absent.
  charge?: number
  outline?: Outline
  // Above zero, the node keeps its label at distances where others lose theirs; higher wins.
  emphasis?: number
  // Marks side by side across the lower core, one per position; undefined leaves a position empty. At most four.
  band?: Array<Rgb | undefined>
  // Unfilled: the core is drawn as a rim, its centre open.
  coreOutline?: 'unfilled'
}

export interface LinkInstruction {
  color: Rgb
  // Rest length for this link; the layout's default when absent.
  distance?: number
}

export interface ActivityContext {
  // The link's source node, or the node itself for a node activity.
  kind?: string
  color: Rgb
  size: number
  onNode: boolean
  // That node's attrs, as last applied.
  attrs?: Readonly<Record<string, unknown>>
}

export interface ActivityInstruction {
  color: Rgb
  radius: number
  durationMs: number
  shape?: 'dot' | 'diamond'
  cue?: Cue
}

// A synthesised sound, in plain numbers: the engine schedules and plays it and knows nothing of what it means.
export interface Cue {
  notes: Array<{ hz: number, atMs: number, ms: number }>
  timbre: { wave: 'sine' | 'triangle' | 'square' | 'sawtooth', partials: Array<[number, number]>, attackMs: number, decayMs: number, filterHz: number }
  gain: number
  // Amplitude modulation at this rate.
  roughnessHz?: number
  // 0 for background grains; a higher cue takes a voice from a lower one, never the reverse.
  priority: number
  // Cues with one key close together merge into one.
  key: string
  // Kept so it can be played again until something says stop.
  repeatMs?: number
}

export interface AudioSettings {
  // 0 is silent.
  gain: number
  // Cues below this priority are not played; background grains are 0.
  minPriority: number
  background: boolean
}

export type AudioState = 'running' | 'suspended' | 'unavailable'

export interface SceneEncoding {
  node(node: SceneNode): NodeInstruction
  link(link: SceneLink): LinkInstruction
  activity(activity: SceneActivity, context: ActivityContext): ActivityInstruction
}

// A link target names its ends as well as its key.
export interface PickTarget { kind: 'node' | 'link', id: Id, ends?: { source: Id, target: Id } }

export type PickResult = (PickTarget & { distance: number }) | null

export interface NodeHandle {
  readonly id: Id
  readonly kind?: string
  readonly label?: string
  readonly desc?: string
  readonly url?: string
  readonly icon?: string
  readonly val?: number
  position(out?: Vector3): Vector3 | null
  radius(): number
}

export interface LinkEnd {
  link: Readonly<SceneLink>
  direction: 'in' | 'out'
}

export interface SceneEvent {
  version: number
  nodes: number
  links: number
  changes: ChangeSet
}

export interface SceneEvents {
  loaded: SceneEvent
  changed: SceneEvent
  settled: { version: number }
  activityRejected: { activityId: Id, reason: string }
}

export type Unsubscribe = () => void

export interface SceneStats {
  nodes: number
  links: number
  drawCalls?: number
  referenceDrawCalls?: number
  activitiesRejected: number
  layoutMsPerTick?: number
  activitiesInFlight?: number
  activitiesDropped?: number
}

export interface SceneRenderer {
  applySnapshot(snapshot: SceneSnapshot): void
  applyDelta(delta: SceneDelta): DeltaResult
  emitActivity(activity: SceneActivity): void
  clear(): void

  readonly size: number
  node(id: Id): NodeHandle | undefined
  nodes(filter?: { kinds?: ReadonlySet<string> }): Iterable<NodeHandle>
  neighbours(id: Id): Iterable<Id>
  // The contract node or link as last applied, without the store's own fields.
  record(id: Id): Readonly<SceneNode> | undefined
  linkRecord(source: Id, target: Id): Readonly<SceneLink> | undefined
  links(id: Id): Iterable<LinkEnd>
  pick(ray: Ray): PickResult

  setNodeState(id: Id, state: NodeState): void
  // A hidden link is neither drawn nor picked; a link to a hidden node is hidden regardless. One flag per relation
  // type, in the link's order, hides its strands one by one; the link is hidden when all are.
  setLinkHidden(source: Id, target: Id, hidden: boolean | ReadonlyArray<boolean>): void
  // How opaque a link is drawn, 0 to 1: one value, or one per relation type in the link's order.
  setLinkOpacity(source: Id, target: Id, opacity: number | ReadonlyArray<number>): void
  setHover(target: PickTarget | null): void
  // A pinned node keeps its current position while the layout runs.
  pin(id: Id): void
  // Holds the named axes of a node at the given values; the others stay under the layout. Replaces any earlier one.
  constrain(id: Id, axes: AxisConstraint, options?: ConstrainOptions): void
  // Where a ray meets the plane at `at` on one axis, in the scene's own coordinates; undefined when it never does.
  pickPlane(ray: Ray, plane: { axis: 'x' | 'y' | 'z', at: number }): [number, number, number] | undefined
  unpin(id: Id): void
  // Draws a node towards a target with the layout's positioning forces; undefined stops.
  pull(id: Id, target: PullTarget | undefined): void
  setForces(forces: LayoutForces): void
  // Each group is replaced on its own, so geometry that follows the data need not rebuild the rest.
  setReference(items: ReferenceItem[], group?: string): void
  setWorldTransform(transform: WorldTransform): void
  readonly worldTransform: WorldTransform
  setEncoding(encoding: SceneEncoding): void

  setAudio(settings: AudioSettings): void
  // Plays the cue an activity carried again, where its node now is; false when it is no longer held.
  replayCue(activityId: Id): boolean
  // Plays a cue without a position, as a system cue or a legend's example.
  previewCue(cue: Cue): void
  // Browsers start audio only after a gesture; call from one.
  resumeAudio(): void
  readonly audioState: AudioState

  on<K extends keyof SceneEvents>(event: K, cb: (e: SceneEvents[K]) => void): Unsubscribe

  tick(timeMs: number, deltaMs: number): void
  stats(): SceneStats
  dispose(): void
}

export { linkKey } from '../../../contract'

export const emptyChangeSet = (): ChangeSet => ({
  addedNodes: [], removedNodes: [], updatedNodes: [], addedLinks: [], removedLinks: [], updatedLinks: [],
})
