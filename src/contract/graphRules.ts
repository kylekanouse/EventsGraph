export interface GraphChange {
  upsertNodes?: ReadonlyArray<{ id: string }>
  removeNodes?: ReadonlyArray<string>
  upsertLinks?: ReadonlyArray<{ source: string, target: string }>
}

export const linkKey = (source: string, target: string): string => source + '→' + target

// Removals apply before upserts, so a link may name a node the same delta adds, but not one it removes.
export const validateDelta = (delta: GraphChange, isLive: (id: string) => boolean): string | undefined => {

  const removed = new Set<string>(delta.removeNodes || []),
        upserted = new Set<string>()

  for (const node of delta.upsertNodes || []) {
    if (node.id === undefined || node.id === null || node.id === '') { return 'node upsert without an id' }
    if (removed.has(node.id)) { return `node ${node.id} is both removed and upserted` }
    upserted.add(node.id)
  }

  const willExist = (id: string): boolean => upserted.has(id) || (isLive(id) && !removed.has(id))

  for (const link of delta.upsertLinks || []) {
    if (!willExist(link.source)) { return `link ${link.source}→${link.target}: unknown source node ${link.source}` }
    if (!willExist(link.target)) { return `link ${link.source}→${link.target}: unknown target node ${link.target}` }
  }

  return undefined
}

export const validateSnapshot = (graph: { nodes: ReadonlyArray<{ id: string }>, links: ReadonlyArray<{ source: string, target: string }> }): string | undefined => {

  const ids = new Set<string>()
  for (const node of graph.nodes) {
    if (ids.has(node.id)) { return `node ${node.id} appears twice` }
    ids.add(node.id)
  }

  const keys = new Set<string>()
  for (const link of graph.links) {
    const key = linkKey(link.source, link.target)
    if (keys.has(key)) { return `link ${key} appears twice` }
    if (!ids.has(link.source)) { return `link ${key}: unknown source node ${link.source}` }
    if (!ids.has(link.target)) { return `link ${key}: unknown target node ${link.target}` }
    keys.add(key)
  }

  return undefined
}
