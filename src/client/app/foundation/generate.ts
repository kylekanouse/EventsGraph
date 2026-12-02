import { ShapeUtils, Vector2 } from 'three'
import type { ReferenceItem, Rgb } from '../../engine/scene/SceneRenderer'
import { axisValue } from '../space/scales'
import { Coordinates, Extent, SPHERE_RADIUS, extentOf, place } from '../space/systems'
import { AxisSpec, FoundationSpec, SpaceSpec } from '../../../contract'
import { AreaAsset, LabelAsset, LineAsset } from './catalogue'

type Xyz = [number, number, number]

type LonLat = [number, number]

const DEFAULT_COLOR: string = '#6e7681'

export const rgb = (hex: string | undefined): Rgb => {
  const n = parseInt((hex ?? DEFAULT_COLOR).replace('#', ''), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

const range = (from: number, to: number, step: number): number[] => {
  const out: number[] = []
  for (let v = from; v <= to + 1e-9; v += step) { out.push(Number(v.toFixed(6))) }
  return out
}

// A cartesian axis left to the layout has no range, so floors and bands take their width from the extent instead.
const extentFor = (space: SpaceSpec): Extent => {
  const extent = extentOf(space)
  if (space.system !== 'cartesian') { return extent }
  const floor = Math.max(extent.half[0], extent.half[2]) || extent.radius * 1.5
  return { ...extent, half: [extent.half[0] || floor, extent.half[1], extent.half[2] || floor] }
}

// A point of a spherical space, at the surface or at a value of its radius axis.
const project = (space: SpaceSpec, lon: number, lat: number, radiusValue?: number): Xyz | undefined => {
  if (space.system !== 'spherical') { return undefined }
  const attrs: Record<string, unknown> = {}, coordinates: Coordinates = {}
  const set = (axis: AxisSpec, value: number): void => {
    if (axis.coordinate) { coordinates[axis.coordinate] = value } else if (axis.property !== undefined) { attrs[axis.property] = value }
  }
  set(space.lat, lat)
  set(space.lon, lon)
  if (radiusValue !== undefined && space.radius) { set(space.radius, radiusValue) }
  const c = place(space, attrs, coordinates)?.constrain
  return c && c.x !== undefined && c.y !== undefined && c.z !== undefined ? [c.x, c.y, c.z] : undefined
}

// On a table, a line that crosses the map's edge jumps across it; it is cut there instead.
const segmentsOf = (space: SpaceSpec, polylines: Xyz[][]): Float32Array => {
  const seam = space.system === 'spherical' && space.projection === 'table' ? Math.PI * SPHERE_RADIUS : Infinity
  const out: number[] = []
  polylines.forEach((line) => {
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1], b = line[i]
      if (Math.abs(b[0] - a[0]) > seam) { continue }
      out.push(...a, ...b)
    }
  })
  return new Float32Array(out)
}

const geoLine = (space: SpaceSpec, points: Array<[number, number]>, radiusValue?: number): Xyz[] =>
  points.flatMap(([lon, lat]): Xyz[] => { const at = project(space, lon, lat, radiusValue); return at ? [at] : [] })

const graticule = (space: SpaceSpec, step: number, sample: number, radiusValue?: number): Xyz[][] => [
  ...range(-180, 180 - step, step).map((lon) => geoLine(space, range(-90, 90, sample).map((lat) => [lon, lat]), radiusValue)),
  ...range(-90 + step, 90 - step, step).map((lat) => geoLine(space, range(-180, 180, sample).map((lon) => [lon, lat]), radiusValue)),
]

const onGlobe = (space: SpaceSpec): boolean => space.system === 'spherical' && space.projection !== 'table'

// Dashes scale with the space, so they look alike on a globe and on a table seen whole.
const DASHES_ACROSS: number = 160

const lines = (spec: FoundationSpec, space: SpaceSpec, segments: Float32Array, opacity: number = 0.4, facing: boolean = false): ReferenceItem => {
  const dash = 2 * extentFor(space).radius / DASHES_ACROSS
  return {
    id: spec.id, kind: 'lines', segments, color: rgb(spec.style?.color), opacity: spec.style?.opacity ?? opacity, ...(spec.distance ? { distance: spec.distance } : {}),
    ...(facing && onGlobe(space) ? { facing: [0, 0, 0] as Xyz } : {}),
    ...(spec.style?.dashed ? { dash: [dash, dash * 0.5] as [number, number] } : {}),
  }
}

const labels = (spec: FoundationSpec, items: Array<{ text: string, position: Xyz }>): ReferenceItem => ({
  id: `${spec.id}:labels`, kind: 'labels', labels: items, color: spec.style?.color ?? DEFAULT_COLOR, ...(spec.distance ? { distance: spec.distance } : {}),
})

const labelFor = (spec: FoundationSpec, i: number, value: number | string): string => spec.generate?.labels?.[i] ?? String(value)

// A rectangle around a horizontal slice of the extent, at height y.
const outline = (half: Xyz, centre: Xyz, y: number): Xyz[] => {
  const [hx, , hz] = half, [cx, , cz] = centre
  return [[cx - hx, y, cz - hz], [cx + hx, y, cz - hz], [cx + hx, y, cz + hz], [cx - hx, y, cz + hz], [cx - hx, y, cz - hz]]
}

const surface = (spec: FoundationSpec, space: SpaceSpec): ReferenceItem[] => {
  const color = rgb(spec.style?.color ?? '#0d2033'), opacity = spec.style?.opacity ?? 0.55, distance = spec.distance ? { distance: spec.distance } : {}
  if (space.system === 'spherical' && space.projection !== 'table') {
    return [{ id: spec.id, kind: 'surface', shape: 'sphere', centre: [0, 0, 0], size: [SPHERE_RADIUS * 0.995], color, opacity, ...distance }]
  }
  const extent = extentFor(space)
  const y = space.system === 'spherical' ? -0.5 : extent.centre[1] - extent.half[1]
  return [{ id: spec.id, kind: 'surface', shape: 'plane', centre: [extent.centre[0], y, extent.centre[2]], size: [2 * extent.half[0], 2 * extent.half[2]], color, opacity, ...distance }]
}

const grid = (spec: FoundationSpec, space: SpaceSpec): ReferenceItem[] => {
  if (space.system === 'polar') { return [] }
  if (space.system === 'spherical') { return [lines(spec, space, segmentsOf(space, graticule(space, spec.generate?.step ?? 30, 3)), 0.3, true)] }
  const extent = extentFor(space), [hx, hy, hz] = extent.half, [cx, cy, cz] = extent.centre, y = cy - hy, step = spec.generate?.step ?? Math.max(hx, hz) / 5
  const out: Xyz[][] = [
    ...range(cx - hx, cx + hx, step).map((x): Xyz[] => [[x, y, cz - hz], [x, y, cz + hz]]),
    ...range(cz - hz, cz + hz, step).map((z): Xyz[] => [[cx - hx, y, z], [cx + hx, y, z]]),
  ]
  return [lines(spec, space, segmentsOf(space, out), 0.3)]
}

const numericValues = (spec: FoundationSpec): number[] => (spec.generate?.values ?? []).map(Number).filter(Number.isFinite)

const RING_SEGMENTS: number = 96

// Rings in the horizontal plane at the radius axis's values, labelled where each crosses the far side.
const rings = (spec: FoundationSpec, space: Extract<SpaceSpec, { system: 'polar' }>): ReferenceItem[] => {
  const y = extentFor(space).centre[1]
  const levels = (spec.generate?.values ?? []).flatMap((value, i) => {
    const r = axisValue(space.radius, value)
    return r === undefined || r <= 0 ? [] : [{ r, text: labelFor(spec, i, value) }]
  })
  const polylines = levels.map(({ r }) => range(0, RING_SEGMENTS, 1).map((i): Xyz => [r * Math.sin(2 * Math.PI * i / RING_SEGMENTS), y, -r * Math.cos(2 * Math.PI * i / RING_SEGMENTS)]))
  return [lines(spec, space, segmentsOf(space, polylines), 0.35), labels(spec, levels.map(({ r, text }) => ({ text, position: [0, y, r] as Xyz })))]
}

const shells = (spec: FoundationSpec, space: SpaceSpec): ReferenceItem[] => {
  if (space.system === 'polar') { return rings(spec, space) }
  if (space.system !== 'spherical') { return [] }
  if (space.projection === 'table') { return bands({ ...spec, generate: { ...spec.generate, axis: 'radius' } }, space) }
  const values = numericValues(spec)
  const polylines = values.flatMap((value) => graticule(space, spec.generate?.step ?? 30, 6, value))
  const text = values.flatMap((value, i) => { const at = project(space, (space.centreLon ?? 0) + 90, 0, value); return at ? [{ text: labelFor(spec, i, value), position: at }] : [] })
  return [lines(spec, space, segmentsOf(space, polylines), 0.2, true), labels(spec, text)]
}

const bands = (spec: FoundationSpec, space: SpaceSpec): ReferenceItem[] => {
  if (space.system === 'polar') { return spec.generate?.axis === 'radius' ? rings(spec, space) : [] }
  const extent = extentFor(space), values = spec.generate?.values ?? [], axis = spec.generate?.axis ?? 'y'
  const levels = values.flatMap((value, i): Array<{ y: number, text: string }> => {
    if (space.system === 'spherical') {
      const at = axis === 'radius' ? project(space, space.centreLon ?? 0, 0, Number(value)) : undefined
      return at ? [{ y: at[1], text: labelFor(spec, i, value) }] : []
    }
    const spec3 = space.system === 'cartesian' && (axis === 'x' || axis === 'y' || axis === 'z') ? space[axis] : undefined
    const at = spec3 ? axisValue(spec3, value) : undefined
    return at === undefined ? [] : [{ y: at, text: labelFor(spec, i, value) }]
  })
  if (space.system === 'cartesian' && axis !== 'y') { return [] }
  const corner = (y: number): Xyz => [extent.centre[0] + extent.half[0], y, extent.centre[2] + extent.half[2]]
  return [
    lines(spec, space, segmentsOf(space, levels.map(({ y }) => outline(extent.half, extent.centre, y))), 0.35),
    labels(spec, levels.map(({ y, text }) => ({ text, position: corner(y) }))),
  ]
}

// Flat across the extent, at the y axis's first listed value or on the floor.
const image = (spec: FoundationSpec, space: SpaceSpec, url: unknown): ReferenceItem[] => {
  if (typeof url !== 'string' || space.system === 'spherical') { return [] }
  const extent = extentFor(space), [hx, hy, hz] = extent.half, [cx, cy, cz] = extent.centre
  const level = spec.generate?.values?.[0]
  const at = space.system === 'cartesian' && space.y && level !== undefined ? axisValue(space.y, level) : undefined
  return [{
    id: spec.id, kind: 'image', url, centre: [cx, at ?? cy - hy, cz], size: [2 * hx, 2 * hz], opacity: spec.style?.opacity ?? 0.9,
    ...(spec.distance ? { distance: spec.distance } : {}),
  }]
}

const axisLine = (spec: FoundationSpec, space: SpaceSpec): ReferenceItem[] => {
  const axis = spec.generate?.axis
  if (space.system !== 'cartesian' || (axis !== 'x' && axis !== 'y' && axis !== 'z')) { return [] }
  const axisSpec = space[axis]
  if (!axisSpec?.range) { return [] }
  const point = (v: number): Xyz => { const p: Xyz = [0, 0, 0]; p['xyz'.indexOf(axis)] = v; return p }
  const ticks = (spec.generate?.values ?? axisSpec.order ?? []).flatMap((value, i) => {
    const at = axisValue(axisSpec, value)
    return at === undefined ? [] : [{ text: labelFor(spec, i, value), position: point(at) }]
  })
  return [lines(spec, space, segmentsOf(space, [[point(axisSpec.range[0]), point(axisSpec.range[1])]]), 0.6), labels(spec, ticks)]
}

const DEG: number = Math.PI / 180

// On a globe a flat triangle cuts under the curve; triangles this many degrees across stay within a fraction of a
// unit of it. A table is linear in longitude and latitude, so only the sizes that keep the edge test sound apply.
const GLOBE_EDGE: number = 3
const TABLE_EDGE: number = 45
const SEAM_EDGE: number = 0.25
const MAX_DEPTH: number = 18

const pairs = (flat: number[]): LonLat[] => flat.flatMap((_v, i): LonLat[] => i % 2 ? [] : [[flat[i], flat[i + 1]]])

// Longitudes continuous along the ring, so a ring across the antimeridian triangulates as one shape; a ring that
// circles a pole comes back 360° from where it started and is closed through that pole.
const unwrap = (ring: LonLat[], near?: number): LonLat[] => {
  const out: LonLat[] = []
  ring.forEach(([lon, lat]) => {
    const prev = out.length ? out[out.length - 1][0] : near ?? lon
    out.push([lon + 360 * Math.round((prev - lon) / 360), lat])
  })
  if (out.length && Math.abs(out[out.length - 1][0] - out[0][0]) > 180) {
    const pole = out.reduce((sum, [, lat]) => sum + lat, 0) > 0 ? 90 : -90
    out.push([out[out.length - 1][0], pole], [out[0][0], pole])
  }
  return out
}

const arc = (a: LonLat, b: LonLat, globe: boolean): number =>
  Math.hypot((b[0] - a[0]) * (globe ? Math.cos((a[1] + b[1]) / 2 * DEG) : 1), b[1] - a[1])

// Polygons in longitude and latitude, filled. On a table a triangle across the map's edge is split down to a sliver
// and the sliver dropped, as lines are cut there.
const areas = (spec: FoundationSpec, space: SpaceSpec, asset: AreaAsset | undefined): ReferenceItem[] => {
  if (space.system !== 'spherical') { return [] }
  const globe = space.projection !== 'table', seam = Math.PI * SPHERE_RADIUS, out: number[] = []
  const emit = (tri: LonLat[], depth: number): void => {
    const points = tri.map(([lon, lat]) => project(space, lon, lat))
    if (points.some((p) => !p)) { return }
    const xs = points.map((p) => (p as Xyz)[0]), crosses = !globe && Math.max(...xs) - Math.min(...xs) > seam
    const edges = [0, 1, 2].map((i) => arc(tri[i], tri[(i + 1) % 3], globe))
    const i = edges.indexOf(Math.max(...edges))
    if (edges[i] > (crosses ? SEAM_EDGE : globe ? GLOBE_EDGE : TABLE_EDGE) && depth < MAX_DEPTH) {
      const a = tri[i], b = tri[(i + 1) % 3], c = tri[(i + 2) % 3], m: LonLat = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      emit([a, m, c], depth + 1)
      emit([m, b, c], depth + 1)
      return
    }
    if (!crosses) { points.forEach((p) => out.push(...(p as Xyz))) }
  }
  ;(asset?.areas ?? []).forEach(([outer, ...holes]) => {
    if (!outer) { return }
    const contour = unwrap(pairs(outer)).map(([lon, lat]) => new Vector2(lon, lat))
    const mid = contour.reduce((sum, v) => sum + v.x, 0) / (contour.length || 1)
    const inner = holes.map((hole) => unwrap(pairs(hole), mid).map(([lon, lat]) => new Vector2(lon, lat)))
    const faces = ShapeUtils.triangulateShape(contour, inner)
    const vertices = [...contour, ...inner.flat()]
    faces.forEach((face) => emit(face.map((k): LonLat => [vertices[k].x, vertices[k].y]), 0))
  })
  return [{
    id: spec.id, kind: 'fill', triangles: new Float32Array(out), color: rgb(spec.style?.color), opacity: spec.style?.opacity ?? 0.3,
    ...(spec.distance ? { distance: spec.distance } : {}), ...(globe ? { facing: [0, 0, 0] as Xyz } : {}),
  }]
}

/**
 * generate
 *
 * @description A foundation's reference geometry in its space's coordinates, from its primitive and, for catalogue
 *              primitives, its loaded asset (an image's is its URL). A primitive that does not fit the space
 *              gives nothing.
 */

export const generate = (spec: FoundationSpec, space: SpaceSpec, asset?: unknown): ReferenceItem[] => {
  switch (spec.primitive) {
    case 'surface': return surface(spec, space)
    case 'grid': return grid(spec, space)
    case 'shells': return shells(spec, space)
    case 'bands': return bands(spec, space)
    case 'axis': return axisLine(spec, space)
    case 'lines': {
      const polylines = ((asset as LineAsset | undefined)?.lines ?? []).map((flat) => geoLine(space, flat.flatMap((_v, i) => i % 2 ? [] : [[flat[i], flat[i + 1]] as [number, number]])))
      return [lines(spec, space, segmentsOf(space, polylines), 0.7, true)]
    }
    case 'areas': return areas(spec, space, asset as AreaAsset | undefined)
    case 'image': return image(spec, space, asset)
    case 'labels': {
      const items = ((asset as LabelAsset | undefined)?.labels ?? []).flatMap(({ text, lon, lat }) => { const at = project(space, lon, lat); return at ? [{ text, position: at }] : [] })
      return [labels(spec, items)]
    }
  }
}
