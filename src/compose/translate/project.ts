import { Activity, DEFAULT_LIMITS, Link, MAX_LINK_KINDS, Node, Provenance, linkKey, provenanceField } from '../../contract'
import World, { MergedEntity, Props, Ref, Value } from '../World'
import { provenances } from '../provenance'
import { Evaluate, compileAll } from './expression'
import { Occurrence } from './translate'

export interface Projection {
  // Per type, the node's label, read from what is known of the entity; `*` for any other type.
  labels?: Record<string, string>
  // Attrs every node gains, read the same way.
  attrs?: Record<string, string>
  // Attrs from related entities: how many there are, and the centre of their positions.
  aggregates?: Aggregate[]
}

// For entities of `type`, the entities that relate to them by `relation`.
export interface Aggregate {
  type: string
  relation: string
  count?: string
  centroid?: { lat: string, lon: string }
}

const RAD: number = Math.PI / 180

// The mean direction of points on a sphere, so a group across the antimeridian is centred where it is.
export const centroid = (points: ReadonlyArray<{ lat: number, lon: number }>): { lat: number, lon: number } | undefined => {
  if (!points.length) { return undefined }
  let x = 0, y = 0, z = 0
  points.forEach(({ lat, lon }) => {
    x += Math.cos(lat * RAD) * Math.cos(lon * RAD)
    y += Math.cos(lat * RAD) * Math.sin(lon * RAD)
    z += Math.sin(lat * RAD)
  })
  const round = (v: number): number => Number(v.toFixed(4))
  return { lat: round(Math.atan2(z, Math.hypot(x, y)) / RAD), lon: round(Math.atan2(y, x) / RAD) }
}

const isValue = (value: unknown): value is Value => typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))

// What a projection's expressions read: the merged properties, with the entity's type, key, contributing sources,
// what each source said, and the properties they disagree on.
const viewOf = (entity: MergedEntity): Record<string, unknown> =>
  ({ ...entity.props, type: entity.type, key: entity.key, sources: entity.sources, bySource: entity.bySource, conflicts: entity.conflicts.map((c) => c.property), stub: entity.stub })

// Kinds sorted by name, so which one leads does not depend on which source reported first.
const linksOf = (world: World): Link[] => {
  const byPair = new Map<string, { source: string, target: string, kinds: string[] }>()
  world.relations().forEach((relation) => {
    const key = linkKey(relation.from, relation.to)
    const pair = byPair.get(key) ?? { source: relation.from, target: relation.to, kinds: [] }
    pair.kinds.push(relation.type)
    byPair.set(key, pair)
  })
  return [...byPair.values()].map(({ source, target, kinds }) => {
    const sorted = [...new Set(kinds)].sort().slice(0, MAX_LINK_KINDS)
    return { source, target, kind: sorted[0], ...(sorted.length > 1 ? { kinds: sorted } : {}) }
  })
}

// A node's attrs within the contract's limit, in order.
export const keepAttrs = (attrs: Props): Props => Object.fromEntries(Object.entries(attrs).slice(0, DEFAULT_LIMITS.maxAttrs))

export interface CompiledProjection {
  graph(world: World): { nodes: Node[], links: Link[] }
  activity(world: World, occurrence: Occurrence, id: string, now: number): Activity | undefined
}

/**
 * compileProjection
 *
 * @description The graph a viewer receives from a world: a node per entity, by world id and of its type, labelled
 *              and with attrs from its merged properties plus the projection's own; a link per relation; and an
 *              activity per occurrence on entities the world holds. Occurrences on anything else are dropped.
 */

export const compileProjection = (projection: Projection = {}, sourceName: (source: string) => string = (source) => source): CompiledProjection => {
  const labels: Record<string, Evaluate> = compileAll(projection.labels ?? {})
  const derived: Record<string, Evaluate> = compileAll(projection.attrs ?? {})

  const aggregates = projection.aggregates ?? []

  const aggregated = (world: World, entity: MergedEntity): Props => {
    const out: Props = {}
    aggregates.filter((rule) => rule.type === entity.type).forEach((rule) => {
      const related = world.relations().filter((r) => r.type === rule.relation && r.to === entity.id).flatMap((r) => { const e = world.entity(r.from); return e ? [e] : [] })
      if (rule.count) { out[rule.count] = related.length }
      if (rule.centroid) {
        const { lat, lon } = rule.centroid
        const centre = centroid(related.flatMap((e) => typeof e.props[lat] === 'number' && typeof e.props[lon] === 'number' ? [{ lat: e.props[lat] as number, lon: e.props[lon] as number }] : []))
        if (centre) { out[lat] = centre.lat; out[lon] = centre.lon }
      }
    })
    return out
  }

  const node = (world: World, entity: MergedEntity, provenance: Provenance | undefined): Node => {
    const view = viewOf(entity)
    const attrs: Props = { ...entity.props, ...(aggregates.length ? aggregated(world, entity) : {}) }
    Object.entries(derived).forEach(([name, evaluate]) => {
      const value = evaluate(view)
      if (isValue(value)) { attrs[name] = value }
    })
    const kept = keepAttrs(attrs)
    const label = (labels[entity.type] ?? labels['*'])?.(view)
    return {
      id: entity.id, kind: entity.type, label: typeof label === 'string' ? label.slice(0, DEFAULT_LIMITS.maxTextLength) : entity.key,
      ...(Object.keys(kept).length ? { attrs: kept } : {}),
      ...(provenance ? { provenance: provenanceField(provenance) } : {}),
    }
  }

  return {
    graph: (world) => {
      const entities = world.entities()
      const provenance = provenances(entities, (entity) => entity.sources.map(sourceName))
      return {
        nodes: entities.map((entity) => node(world, entity, provenance.get(entity.id))),
        links: linksOf(world),
      }
    },
    activity: (world, occurrence, id, now) => {
      const one = 'key' in occurrence.on ? world.idOf(occurrence.on as Ref) : undefined
      const between = 'from' in occurrence.on ? { source: world.idOf(occurrence.on.from), target: world.idOf(occurrence.on.to) } : undefined
      if (!one && !(between?.source && between.target)) { return undefined }
      return {
        id, kind: occurrence.type, at: new Date(Math.min(occurrence.at ?? now, now)).toISOString(),
        ...(one ? { node: one } : { source: between?.source as string, target: between?.target as string }),
        ...(occurrence.magnitude !== undefined ? { magnitude: occurrence.magnitude } : {}),
        ...(occurrence.label ? { label: occurrence.label.slice(0, DEFAULT_LIMITS.maxTextLength) } : {}),
        ...(occurrence.attrs ? { attrs: occurrence.attrs } : {}),
      }
    },
  }
}

const refKey = (on: Occurrence['on']): string => 'key' in on ? `${on.type}\u0000${on.key}` : `${on.from.type}\u0000${on.from.key}\u0001${on.to.type}\u0000${on.to.key}`

/**
 * Windower
 *
 * @description Thins a fast stream. Occurrences whose binding has a window are counted per entity over the window,
 *              and only the first `sample` of each are let through; the rest pass unchanged. A count names the
 *              property it becomes on the entity (`countAs`).
 */

export class Windower {

  private _windows: Map<string, { started: number, count: number, sent: number, occurrence: Occurrence }> = new Map()

  add(occurrences: ReadonlyArray<Occurrence>, now: number): Occurrence[] {
    return occurrences.filter((occurrence) => {
      const window = occurrence.window
      if (!window) { return true }
      const key = `${occurrence.type}\u0002${refKey(occurrence.on)}`
      let open = this._windows.get(key)
      if (!open || now - open.started >= window.seconds * 1000) { open = { started: now, count: 0, sent: 0, occurrence }; this._windows.set(key, open) }
      open.count++
      if (open.sent >= window.sample) { return false }
      open.sent++
      return true
    })
  }

  // The current window's count for each entity, as the property its binding names.
  counts(now: number): Array<{ ref: Ref, property: string, count: number }> {
    const out: Array<{ ref: Ref, property: string, count: number }> = []
    this._windows.forEach((open, key) => {
      const window = open.occurrence.window
      if (!window || now - open.started >= window.seconds * 1000) { this._windows.delete(key); return }
      if (window.countAs && 'key' in open.occurrence.on) { out.push({ ref: open.occurrence.on, property: window.countAs, count: open.count }) }
    })
    return out
  }
}
