import { EncodingProfile, Link, ManifestContext, Node, linkKey } from '../../../contract'
import type { SceneReader } from '../SceneReader'

// The example remote source's topology context, as the server serves it with its field policy.
export const profile: EncodingProfile = {
  nodes: [
    { match: { kind: 'gateway' }, color: '#58a6ff', size: 9 },
    { match: { kind: 'database' }, color: '#bc8cff', size: 7 },
    {
      match: { kind: 'service' },
      color: { from: 'attrs.status', map: { ok: '#3fb950', degraded: '#d29922', down: '#f85149' }, default: '#8b949e' },
      size: { from: 'attrs.weight', scale: 'sqrt', domain: [1, 10], range: [3, 9] },
    },
  ],
  links: [{ match: { kind: 'reads' }, distance: 25, color: '#6e7681' }],
  activities: [
    { match: { kind: 'request' }, particle: { color: '#58a6ff', width: 3 } },
    { match: { kind: 'error' }, pulse: { color: '#f85149', scale: 1.8 } },
  ],
}

export const context: ManifestContext = {
  id: 'topology', label: 'Service topology (live)', streamable: true, params: { type: 'object', properties: {} },
  fields: { node: ['status', 'weight'] }, encoding: profile,
}

export const nodes: Node[] = [
  { id: 'gateway', label: 'Gateway', kind: 'gateway' },
  { id: 'db', label: 'Database', kind: 'database' },
  { id: 'svc-7', label: 'Service 7', kind: 'service', attrs: { status: 'degraded', weight: 4 } },
  { id: 'svc-8', label: 'Service 8', kind: 'service', attrs: { weight: 2 } },
  { id: 'loose', label: 'Loose' },
]

export const links: Link[] = [
  { source: 'gateway', target: 'svc-7', kind: 'calls' },
  { source: 'svc-7', target: 'db', kind: 'reads' },
  { source: 'gateway', target: 'svc-8', kind: 'calls' },
]

export const fakeReader = (ns: Node[] = nodes, ls: Link[] = links): SceneReader => {
  const byId = new Map(ns.map((n) => [n.id, n]))
  const byKey = new Map(ls.map((l) => [linkKey(l.source, l.target), l]))
  return {
    get size() { return byId.size },
    record: (id) => byId.get(id),
    linkRecord: (s, t) => byKey.get(linkKey(s, t)),
    links: (id) => ls.filter((l) => l.source === id || l.target === id).map((link) => ({ link, direction: link.source === id ? 'out' : 'in' })),
    neighbours: (id) => ls.flatMap((l) => l.source === id ? [l.target] : l.target === id ? [l.source] : []),
    nodes: () => ns.filter((n) => byId.has(n.id)).map((n) => ({ id: n.id, label: n.label, kind: n.kind, position: () => null, radius: () => 1 })),
    on: () => () => {},
  }
}
