import IGraphData from '../../../server/domain/IGraphData'
import IEventData from '../../../server/domain/IEventData'
import { Id, SceneActivity, SceneDelta, SceneLink, SceneNode, SceneSnapshot } from './SceneRenderer'

type Endpoint = string | number | { id?: string | number } | undefined

const endpointId = (endpoint: Endpoint): Id | undefined => {
  if (endpoint === undefined || endpoint === null) { return undefined }
  if (typeof endpoint === 'object') { return (endpoint.id === undefined) ? undefined : String(endpoint.id) }
  return String(endpoint)
}

const optionalString = (value: unknown): string | undefined =>
  (value === undefined || value === null || value === '') ? undefined : String(value)

export const nodeFromV1 = (raw: any): SceneNode => ({
  id: String(raw.id),
  label: optionalString(raw.label),
  kind: optionalString(raw.kind ?? raw.type),
  group: raw.group,
  val: (typeof raw.val === 'number') ? raw.val : undefined,
  color: optionalString(raw.color),
  icon: optionalString(raw.icon),
  desc: optionalString(raw.desc),
  url: optionalString(raw.url),
})

export const linkFromV1 = (raw: any): SceneLink | undefined => {
  const source = endpointId(raw.source),
        target = endpointId(raw.target)

  if (source === undefined || target === undefined) { return undefined }

  return {
    source,
    target,
    label: optionalString(raw.label),
    kind: optionalString(raw.kind ?? raw.type),
    val: (typeof raw.val === 'number') ? raw.val : undefined,
  }
}

const linksFromV1 = (links: any[] | undefined): SceneLink[] =>
  (links || []).map(linkFromV1).filter((link): link is SceneLink => link !== undefined)

export const snapshotFromV1 = (data: IGraphData): SceneSnapshot => ({
  nodes: (data.nodes || []).filter((n: any) => n && n.id !== undefined).map(nodeFromV1),
  links: linksFromV1(data.links),
})

export const deltaFromV1 = (data: IGraphData): SceneDelta => {
  const { nodes, links } = snapshotFromV1(data)
  return { upsertNodes: nodes, upsertLinks: links }
}

export const activityFromV1 = (event: IEventData): SceneActivity => ({
  id: event.id ? String(event.id) : 'v1:' + (event.timestamp ?? Date.now()) + ':' + event.source + '→' + event.target,
  kind: optionalString(event.type ?? event.category),
  source: endpointId(event.source),
  target: endpointId(event.target),
  magnitude: (typeof event.val === 'number') ? event.val : undefined,
  label: optionalString(event.label),
})

// v1 streams send nodes with no links to the existing graph; each batch is chained to the previous batch's first node.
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
