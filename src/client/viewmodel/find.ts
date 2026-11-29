import type { SceneReader } from './SceneReader'

export interface FindResult {
  id: string
  label?: string
  kind?: string
}

// Lower is better: exact id, exact label, label prefix, word prefix, then anywhere in the label or id.
const score = (query: string, id: string, label: string | undefined): number | undefined => {
  const l = label?.toLowerCase() ?? '', i = id.toLowerCase()
  if (i === query) { return 0 }
  if (l === query) { return 1 }
  if (l.startsWith(query)) { return 2 }
  if (l.split(/[\s_\-./:]+/).some((word) => word.startsWith(query))) { return 3 }
  if (i.startsWith(query)) { return 4 }
  if (l.includes(query)) { return 5 }
  if (i.includes(query)) { return 6 }
  return undefined
}

export const find = (reader: Pick<SceneReader, 'nodes'>, query: string, limit: number = 8): FindResult[] => {
  const wanted = query.trim().toLowerCase()
  if (!wanted) { return [] }
  const hits: Array<FindResult & { score: number }> = []
  for (const node of reader.nodes()) {
    const s = score(wanted, node.id, node.label)
    if (s !== undefined) { hits.push({ id: node.id, label: node.label, kind: node.kind, score: s }) }
  }
  return hits
    .sort((a, b) => a.score - b.score || (a.label ?? a.id).length - (b.label ?? b.id).length || (a.label ?? a.id).localeCompare(b.label ?? b.id))
    .slice(0, limit)
    .map((hit) => ({ id: hit.id, label: hit.label, kind: hit.kind }))
}
