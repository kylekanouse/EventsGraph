import { Activity, DEFAULT_LIMITS, Link, Node } from '../../contract'
import World, { MergedEntity, Props, Ref, Value } from '../World'
import { Evaluate, compileAll } from './expression'
import { Occurrence } from './translate'

export interface Projection {
  // Per type, the node's label, read from what is known of the entity; `*` for any other type.
  labels?: Record<string, string>
  // Attrs every node gains, read the same way.
  attrs?: Record<string, string>
}

const isValue = (value: unknown): value is Value => typeof value === 'string' || typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))

// What a projection's expressions read: the merged properties, with the entity's type, key, contributing sources and
// the properties they disagree on.
const viewOf = (entity: MergedEntity): Record<string, unknown> =>
  ({ ...entity.props, type: entity.type, key: entity.key, sources: entity.sources, conflicts: entity.conflicts.map((c) => c.property), stub: entity.stub })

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

export const compileProjection = (projection: Projection = {}): CompiledProjection => {
  const labels: Record<string, Evaluate> = compileAll(projection.labels ?? {})
  const derived: Record<string, Evaluate> = compileAll(projection.attrs ?? {})

  const node = (entity: MergedEntity): Node => {
    const view = viewOf(entity)
    const attrs: Props = { ...entity.props }
    Object.entries(derived).forEach(([name, evaluate]) => {
      const value = evaluate(view)
      if (isValue(value)) { attrs[name] = value }
    })
    const kept = Object.fromEntries(Object.entries(attrs).slice(0, DEFAULT_LIMITS.maxAttrs))
    const label = (labels[entity.type] ?? labels['*'])?.(view)
    return { id: entity.id, kind: entity.type, label: typeof label === 'string' ? label.slice(0, DEFAULT_LIMITS.maxTextLength) : entity.key, ...(Object.keys(kept).length ? { attrs: kept } : {}) }
  }

  return {
    graph: (world) => ({
      nodes: world.entities().map(node),
      links: world.relations().map((relation) => ({ source: relation.from, target: relation.to, kind: relation.type })),
    }),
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
