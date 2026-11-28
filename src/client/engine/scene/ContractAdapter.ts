import {
  ActivityV2, DeltaMessage, EventDataV1 as IEventData, GraphDataV1 as IGraphData, LinkV2, NodeV2, SnapshotMessage,
  activityFromV1 as activityV2FromV1, graphFromV1,
} from '../../../contract'
import { Id, SceneActivity, SceneDelta, SceneLink, SceneNode, SceneSnapshot } from './SceneRenderer'

const nodeFromV2 = (node: NodeV2): SceneNode => ({
  id: node.id, label: node.label, kind: node.kind, group: node.group, val: node.val, color: node.color, icon: node.icon,
  desc: node.desc, url: node.url, attrs: node.attrs,
})

const linkFromV2 = (link: LinkV2): SceneLink => ({
  source: link.source, target: link.target, label: link.label, kind: link.kind, val: link.val, attrs: link.attrs,
})

export const snapshotFromV2 = (message: SnapshotMessage): SceneSnapshot => ({
  feed: message.feed,
  seq: message.seq,
  nodes: message.graph.nodes.map(nodeFromV2),
  links: message.graph.links.map(linkFromV2),
})

export const deltaFromV2 = (message: DeltaMessage): SceneDelta => ({
  feed: message.feed,
  seq: message.seq,
  upsertNodes: message.delta.upsertNodes?.map(nodeFromV2),
  removeNodes: message.delta.removeNodes,
  upsertLinks: message.delta.upsertLinks?.map(linkFromV2),
  removeLinks: message.delta.removeLinks,
})

export const activityFromV2 = (activity: ActivityV2): SceneActivity => ({
  id: activity.id, kind: activity.kind, source: activity.source, target: activity.target, node: activity.node,
  magnitude: activity.magnitude, label: activity.label, durationMs: activity.durationMs, attrs: activity.attrs,
})

// v1 goes through the contract's v1 → v2 conversion, so both versions reach the scene the same way.

export const snapshotFromV1 = (data: IGraphData): SceneSnapshot => {
  const graph = graphFromV1({ nodes: data.nodes || [], links: data.links || [] })
  return { nodes: graph.nodes.map(nodeFromV2), links: graph.links.map(linkFromV2) }
}

export const deltaFromV1 = (data: IGraphData): SceneDelta => {
  const { nodes, links } = snapshotFromV1(data)
  return { upsertNodes: nodes, upsertLinks: links }
}

export const activityFromV1 = (event: IEventData): SceneActivity => {
  const activity = activityV2FromV1(event)
  return activity ? activityFromV2(activity) : { id: 'v1:' + (event.timestamp ?? Date.now()), kind: event.type ?? event.category }
}

// v1 streams send nodes with no links to the existing graph; each batch is chained to the previous batch's first node.
// v2 sources send their own links, so this applies to v1 only.
export class LinearAssociation {

  private _lastNodeId: Id | undefined

  reset(): void { this._lastNodeId = undefined }

  link(delta: SceneDelta, scene: { size: number, has(id: Id): boolean, firstId(): Id | undefined }, rootNodeId?: Id): SceneDelta {

    const first: SceneNode | undefined = delta.upsertNodes?.[0]

    if (!first || scene.size === 0) { return delta }

    if (this._lastNodeId === undefined || !scene.has(this._lastNodeId)) {
      this._lastNodeId = (rootNodeId !== undefined && scene.has(rootNodeId)) ? rootNodeId : scene.firstId()
    }

    if (this._lastNodeId === undefined || this._lastNodeId === first.id) { return delta }

    const chained: SceneDelta = {
      ...delta,
      upsertLinks: [...(delta.upsertLinks || []), { source: first.id, target: this._lastNodeId, label: undefined, val: 0 }],
    }

    this._lastNodeId = first.id

    return chained
  }
}
