import type { ReferenceItem } from '../engine/scene/SceneRenderer'
import type { LayerSpec } from '../viewmodel/Layers'
import { matches } from '../viewmodel/Layers'
import { rgb } from './foundation/generate'
import { place } from './space/systems'
import { SpaceSpec } from '../../contract'
import { DEFAULT_THEME } from '../theme'
import { identityRole } from '../viewmodel/expression/roles'
import { identitySlotOf } from '../encoding/identity'

interface Entity {
  id?: string
  kind?: string
  attrs?: Record<string, unknown>
}

type Xyz = [number, number, number]

type Xz = [number, number]

export type PositionOf = (id: string) => Xyz | undefined

const DEFAULT_OPACITY: number = 0.45

const HULL_PADDING: number = 8

// From the surface straight down to where the node sits; only where depth is a radius below a surface.
const dropLine = (space: SpaceSpec, node: Entity): number[] => {
  if (space.system !== 'spherical' || !space.radius) { return [] }
  const at = place(space, node.attrs)?.constrain
  const top = place({ ...space, radius: undefined }, node.attrs)?.constrain
  if (!at || !top || at.x === undefined || at.y === undefined || at.z === undefined || top.x === undefined || top.y === undefined || top.z === undefined) { return [] }
  return [top.x, top.y, top.z, at.x, at.y, at.z]
}

const cross = (o: Xz, a: Xz, b: Xz): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

export const convexHull = (points: Xz[]): Xz[] => {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (sorted.length < 3) { return sorted }
  const half = (list: Xz[]): Xz[] => {
    const out: Xz[] = []
    list.forEach((p) => {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], p) <= 0) { out.pop() }
      out.push(p)
    })
    out.pop()
    return out
  }
  return [...half(sorted), ...half([...sorted].reverse())]
}

// Each node becomes a small ring of points first, so one or two nodes still enclose an area and every outline keeps
// its distance from the nodes inside.
const outlineOf = (points: Xyz[]): { loop: Xyz[], label: Xyz } => {
  const y = points.reduce((sum, p) => sum + p[1], 0) / points.length
  const padded = points.flatMap(([x, , z]) => [0, 1, 2, 3, 4, 5, 6, 7].map((i): Xz => [x + HULL_PADDING * Math.cos(i * Math.PI / 4), z + HULL_PADDING * Math.sin(i * Math.PI / 4)]))
  const hull = convexHull(padded)
  const front = hull.reduce((best, p) => p[1] > best[1] ? p : best, hull[0])
  return { loop: [...hull, hull[0]].map(([x, z]): Xyz => [x, y, z]), label: [front[0], y, front[1] + HULL_PADDING / 2] }
}

const hulls = (layer: LayerSpec & { opacity: number }, nodes: Entity[], position: PositionOf): ReferenceItem[] => {
  if (!layer.group) { return [] }
  const groups = new Map<string, Xyz[]>()
  nodes.forEach((node) => {
    const value = node.attrs?.[layer.group as string]
    const at = node.id ? position(node.id) : undefined
    if (value === undefined || value === null || value === '' || !at) { return }
    const key = String(value)
    groups.set(key, [...(groups.get(key) ?? []), at])
  })
  const named = [...groups.entries()].filter(([, points]) => points.length >= 2).sort(([a], [b]) => a.localeCompare(b))
  const opacity = (layer.style?.opacity ?? DEFAULT_OPACITY) * layer.opacity
  return named.flatMap(([name, points]): ReferenceItem[] => {
    // The group value's identity, so a group keeps its colour whatever else is shown.
    const colour = layer.style?.color ?? DEFAULT_THEME.hex(identityRole(identitySlotOf(name)))
    const { loop, label } = outlineOf(points)
    const segments = loop.slice(1).flatMap((p, j) => [...loop[j], ...p])
    return [
      { id: `${layer.id}:${name}`, kind: 'lines', segments: new Float32Array(segments), color: rgb(colour), opacity },
      { id: `${layer.id}:${name}:label`, kind: 'labels', labels: [{ text: name, position: label }], color: colour },
    ]
  })
}

/**
 * derivedGeometry
 *
 * @description Reference geometry derived from the data, for each derived layer on show, over the nodes it selects
 *              that are drawn: drop lines from a surface, or an outline around each group of nodes where they are
 *              now. Groups of one are left out.
 */

export const derivedGeometry = (space: SpaceSpec | undefined, layers: Array<LayerSpec & { opacity: number }>, nodes: Iterable<Entity>, drawn: (node: Entity) => boolean, position: PositionOf = () => undefined): ReferenceItem[] => {
  if (!space || !layers.length) { return [] }
  const all = [...nodes]
  return layers.flatMap((layer): ReferenceItem[] => {
    const selected = all.filter((node) => matches(layer.select, node) && drawn(node))
    if (layer.derive === 'hull') { return hulls(layer, selected, position) }
    if (layer.derive !== 'dropLine') { return [] }
    const segments = selected.flatMap((node) => dropLine(space, node))
    if (!segments.length) { return [] }
    return [{
      id: layer.id, kind: 'lines', segments: new Float32Array(segments), color: rgb(layer.style?.color),
      opacity: (layer.style?.opacity ?? DEFAULT_OPACITY) * layer.opacity,
      ...(space.system === 'spherical' && space.projection !== 'table' ? { facing: [0, 0, 0] as Xyz } : {}),
    }]
  })
}

// Hulls follow the layout, so they need redrawing while it moves; drop lines follow the data only.
export const followsLayout = (layers: ReadonlyArray<LayerSpec>): boolean => layers.some((layer) => layer.derive === 'hull')
