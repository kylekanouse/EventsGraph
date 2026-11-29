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

// Merged ids leave with this delta while their survivor stays; a split's both ends exist after it.
export const validateIdentity = (
  events: ReadonlyArray<{ type: 'merged' | 'split', from: string, into: string }> | undefined,
  delta: GraphChange,
  isLive: (id: string) => boolean,
): string | undefined => {
  const removed = new Set<string>(delta.removeNodes || []), upserted = new Set((delta.upsertNodes || []).map((node) => node.id))
  const after = (id: string): boolean => upserted.has(id) || (isLive(id) && !removed.has(id))
  for (const event of events || []) {
    if (event.from === event.into) { return `${event.type} ${event.from} into itself` }
    if (event.type === 'merged' && !(isLive(event.from) && removed.has(event.from))) { return `merged ${event.from}, which this delta does not remove` }
    if (!after(event.into)) { return `${event.type} into ${event.into}, which does not exist after this delta` }
    if (event.type === 'split' && !after(event.from)) { return `split from ${event.from}, which does not exist after this delta` }
  }
  return undefined
}
