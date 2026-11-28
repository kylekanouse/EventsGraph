import { Id, SceneDelta } from './SceneRenderer'

export const validateDelta = (delta: SceneDelta, isLive: (id: Id) => boolean): string | undefined => {

  const removed = new Set<Id>(delta.removeNodes || []),
        upserted = new Set<Id>()

  for (const node of delta.upsertNodes || []) {
    if (node.id === undefined || node.id === null || node.id === '') { return 'node upsert without an id' }
    if (removed.has(node.id)) { return `node ${node.id} is both removed and upserted` }
    upserted.add(node.id)
  }

  const willExist = (id: Id): boolean => upserted.has(id) || (isLive(id) && !removed.has(id))

  for (const link of delta.upsertLinks || []) {
    if (!willExist(link.source)) { return `link ${link.source}→${link.target}: unknown source node ${link.source}` }
    if (!willExist(link.target)) { return `link ${link.source}→${link.target}: unknown target node ${link.target}` }
  }

  return undefined
}
