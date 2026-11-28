import { Ray, Vector3 } from 'three'

export type Id = string

export type NodeState = 'default' | 'active' | 'dimmed' | 'hidden'

export type Attrs = Record<string, string | number | boolean>

export interface SceneNode {
  id: Id
  label?: string
  kind?: string
  group?: number | string
  val?: number
  color?: string
  icon?: string
  desc?: string
  url?: string
  attrs?: Attrs
}

export interface SceneLink {
  source: Id
  target: Id
  label?: string
  kind?: string
  val?: number
  attrs?: Attrs
}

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

export interface SceneActivity {
  id: Id
  kind?: string
  source?: Id
  target?: Id
  node?: Id
  magnitude?: number
  label?: string
  durationMs?: number
  attrs?: Attrs
}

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

export interface NodeInstruction {
  size: number
  color: Rgb
  icon?: string
  // Many-body strength for this node; the layout's default when absent.
  charge?: number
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
}

export interface ActivityInstruction {
  color: Rgb
  radius: number
  durationMs: number
  sound?: { url: string, volume?: number }
}

export interface SceneEncoding {
  node(node: SceneNode): NodeInstruction
  link(link: SceneLink): LinkInstruction
  activity(activity: SceneActivity, context: ActivityContext): ActivityInstruction
}

export interface PickTarget { kind: 'node' | 'link', id: Id }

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
  pick(ray: Ray): PickResult

  setNodeState(id: Id, state: NodeState): void
  setHover(target: PickTarget | null): void
  // A pinned node keeps its current position while the layout runs.
  pin(id: Id): void
  unpin(id: Id): void
  setEncoding(encoding: SceneEncoding): void

  on<K extends keyof SceneEvents>(event: K, cb: (e: SceneEvents[K]) => void): Unsubscribe

  tick(timeMs: number, deltaMs: number): void
  stats(): SceneStats
  dispose(): void
}

export const linkKey = (source: Id, target: Id): Id => source + '→' + target

export const emptyChangeSet = (): ChangeSet => ({
  addedNodes: [], removedNodes: [], updatedNodes: [], addedLinks: [], removedLinks: [], updatedLinks: [],
})
