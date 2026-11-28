import { Activity, DeltaMessage, Link, Node, SnapshotMessage } from '../../../contract'
import { SceneActivity, SceneDelta, SceneLink, SceneNode, SceneSnapshot } from './SceneRenderer'

const nodeFromContract = (node: Node): SceneNode => ({
  id: node.id, label: node.label, kind: node.kind, group: node.group, val: node.val, color: node.color, icon: node.icon,
  desc: node.desc, url: node.url, attrs: node.attrs,
})

const linkFromContract = (link: Link): SceneLink => ({
  source: link.source, target: link.target, label: link.label, kind: link.kind, val: link.val, attrs: link.attrs,
})

export const snapshotFromContract = (message: SnapshotMessage): SceneSnapshot => ({
  feed: message.feed,
  seq: message.seq,
  nodes: message.graph.nodes.map(nodeFromContract),
  links: message.graph.links.map(linkFromContract),
})

export const deltaFromContract = (message: DeltaMessage): SceneDelta => ({
  feed: message.feed,
  seq: message.seq,
  upsertNodes: message.delta.upsertNodes?.map(nodeFromContract),
  removeNodes: message.delta.removeNodes,
  upsertLinks: message.delta.upsertLinks?.map(linkFromContract),
  removeLinks: message.delta.removeLinks,
})

export const activityFromContract = (activity: Activity): SceneActivity => ({
  id: activity.id, kind: activity.kind, source: activity.source, target: activity.target, node: activity.node,
  magnitude: activity.magnitude, label: activity.label, durationMs: activity.durationMs, attrs: activity.attrs,
})
