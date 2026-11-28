import { Ray, Vector3 } from 'three'

export type Id = string

export type NodeState = 'default' | 'active' | 'dimmed' | 'hidden'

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
}

export interface SceneLink {
  source: Id
  target: Id
  label?: string
  kind?: string
  val?: number
}

export interface SceneSnapshot {
  nodes: SceneNode[]
  links: SceneLink[]
}

export interface SceneDelta {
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

  on<K extends keyof SceneEvents>(event: K, cb: (e: SceneEvents[K]) => void): Unsubscribe

  tick(timeMs: number, deltaMs: number): void
  stats(): SceneStats
  dispose(): void
}

export const linkKey = (source: Id, target: Id): Id => source + '→' + target

export const emptyChangeSet = (): ChangeSet => ({
  addedNodes: [], removedNodes: [], updatedNodes: [], addedLinks: [], removedLinks: [], updatedLinks: [],
})
