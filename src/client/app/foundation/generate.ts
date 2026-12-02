import { ShapeUtils, Vector2 } from 'three'
import type { ReferenceItem, Rgb } from '../../engine/scene/SceneRenderer'
import { axisValue } from '../space/scales'
import { Coordinates, Extent, SPHERE_RADIUS, extentOf, place } from '../space/systems'
import { AxisSpec, FoundationSpec, SpaceAxis, SpaceSpec } from '../../../contract'
import { AreaAsset, LabelAsset, LineAsset } from './catalogue'
import { TICK_CAP, axisText, decadeTicks, linearTicks, niceStep, tickText } from './ticks'

type Xyz = [number, number, number]

type Cartesian = Extract<SpaceSpec, { system: 'cartesian' }>

type Polar = Extract<SpaceSpec, { system: 'polar' }>

type Flat = 'x' | 'y' | 'z'

const FLAT: Flat[] = ['x', 'y', 'z']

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

// The edge is left, bottom, or the side nearest a viewer looking down the z axis; an axis left to the layout has no
// edge, so it is crossed at 0.
const crossing = (space: Cartesian, axis: Flat, through: 'origin' | 'edge' | undefined): number => {
  const spec = space[axis]
  if (!spec?.range) { return 0 }
  if (through === 'origin' && spec.scale !== 'log') {
    const [d0, d1] = spec.domain ?? [0, 1]
    const at = spec.scale === 'ordinal' || (Math.min(d0, d1) <= 0 && Math.max(d0, d1) >= 0) ? axisValue(spec, 0) : undefined
    if (at !== undefined) { return at }
  }
  return axis === 'z' ? Math.max(...spec.range) : Math.min(...spec.range)
}

const gridLines = (centre: number, half: number, step: number, origin: number | undefined): number[] => {
  if (origin === undefined) { return range(centre - half, centre + half, step) }
  const from = origin - step * Math.floor((origin - (centre - half)) / step + 1e-9)
  return range(from, centre + half, step)
}

const RING_SEGMENTS: number = 96

const ring = (r: number, y: number): Xyz[] => range(0, RING_SEGMENTS, 1).map((i): Xyz => [r * Math.sin(2 * Math.PI * i / RING_SEGMENTS), y, -r * Math.cos(2 * Math.PI * i / RING_SEGMENTS)])

const outerRadius = (space: Polar): number => extentFor(space).half[0]

// An angle in the angle axis's own units when the space maps one, otherwise in degrees.
const angleOf = (space: Polar, value: number | string): number | undefined => space.angle ? axisValue(space.angle, value) : Number.isFinite(Number(value)) ? Number(value) : undefined

const SPOKE_CAP: number = 360

const stepped = (domain: [number, number], step: number): number[] => {
  const [lo, hi] = [Math.min(...domain), Math.max(...domain)]
  const out: number[] = []
  for (let v = lo; v < hi - 1e-9 && out.length < SPOKE_CAP; v += step) { out.push(Number(v.toFixed(6))) }
  return out
}

// Each angle at most once per turn, so a step that reaches 360 does not draw the spoke at 0 twice.
const spokeAngles = (values: Array<number | string> | undefined, space: Polar, step: number | undefined): Array<{ value: number | string, theta: number }> => {
  const listed = values ?? (step ? stepped(space.angle?.domain ?? [0, 360], step) : [])
  const seen = new Set<number>()
  return listed.slice(0, SPOKE_CAP).flatMap((value) => {
    const theta = angleOf(space, value)
    if (theta === undefined) { return [] }
    const turn = Number((((theta % 360) + 360) % 360).toFixed(6))
    if (seen.has(turn)) { return [] }
    seen.add(turn)
    return [{ value, theta }]
  })
}

const spokeTo = (theta: number, r: number, y: number): Xyz => [r * Math.sin(theta * Math.PI / 180), y, -r * Math.cos(theta * Math.PI / 180)]

const polarGrid = (spec: FoundationSpec, space: Polar): ReferenceItem[] => {
  const y = extentFor(space).centre[1], outer = outerRadius(space)
  const listed = spec.generate?.values?.flatMap((value) => { const r = axisValue(space.radius, value); return r !== undefined && r > 0 ? [r] : [] })
  const radii = listed ?? [0.25, 0.5, 0.75, 1].map((f) => f * outer)
  const polylines = [
    ...radii.map((r) => ring(r, y)),
    ...spokeAngles(undefined, space, spec.generate?.step ?? 30).map(({ theta }): Xyz[] => [spokeTo(theta, 0, y), spokeTo(theta, outer, y)]),
  ]
  return [lines(spec, space, segmentsOf(space, polylines), 0.3)]
}

const grid = (spec: FoundationSpec, space: SpaceSpec): ReferenceItem[] => {
  if (space.system === 'polar') { return polarGrid(spec, space) }
  if (space.system === 'spherical') { return [lines(spec, space, segmentsOf(space, graticule(space, spec.generate?.step ?? 30, 3)), 0.3, true)] }
  const extent = extentFor(space), [hx, , hz] = extent.half, [cx, cy, cz] = extent.centre, step = spec.generate?.step ?? Math.max(hx, hz) / 5
  const through = spec.generate?.through, origin = (axis: Flat): number | undefined => through === 'origin' ? crossing(space, axis, through) : undefined
  if (spec.generate?.plane === 'xy') {
    const hy = extent.half[1] || Math.max(hx, hz), z = crossing(space, 'z', through)
    const out: Xyz[][] = [
      ...gridLines(cx, hx, step, origin('x')).map((x): Xyz[] => [[x, cy - hy, z], [x, cy + hy, z]]),
      ...gridLines(cy, hy, step, origin('y')).map((y): Xyz[] => [[cx - hx, y, z], [cx + hx, y, z]]),
    ]
    return [lines(spec, space, segmentsOf(space, out), 0.3)]
  }
  const y = crossing(space, 'y', through)
  const out: Xyz[][] = [
    ...gridLines(cx, hx, step, origin('x')).map((x): Xyz[] => [[x, y, cz - hz], [x, y, cz + hz]]),
    ...gridLines(cz, hz, step, origin('z')).map((z): Xyz[] => [[cx - hx, y, z], [cx + hx, y, z]]),
  ]
  return [lines(spec, space, segmentsOf(space, out), 0.3)]
}

const numericValues = (spec: FoundationSpec): number[] => (spec.generate?.values ?? []).map(Number).filter(Number.isFinite)

// Rings in the horizontal plane at the radius axis's values, labelled where each crosses the far side.
const rings = (spec: FoundationSpec, space: Polar): ReferenceItem[] => {
  const y = extentFor(space).centre[1]
  const levels = (spec.generate?.values ?? []).flatMap((value, i) => {
    const r = axisValue(space.radius, value)
    return r === undefined || r <= 0 ? [] : [{ r, text: labelFor(spec, i, value) }]
  })
  return [lines(spec, space, segmentsOf(space, levels.map(({ r }) => ring(r, y))), 0.35), labels(spec, levels.map(({ r, text }) => ({ text, position: [0, y, r] as Xyz })))]
}

const RIM_LABEL: number = 1.08

const spokes = (spec: FoundationSpec, space: Polar): ReferenceItem[] => {
  const y = extentFor(space).centre[1], outer = outerRadius(space), format = spec.generate?.ticks?.format ?? 'plain'
  const angles = spokeAngles(spec.generate?.values, space, spec.generate?.step)
  const text = (value: number | string, i: number): string => spec.generate?.labels?.[i] ?? (typeof value === 'number' ? tickText(value, format) : value)
  return [
    lines(spec, space, segmentsOf(space, angles.map(({ theta }): Xyz[] => [spokeTo(theta, 0, y), spokeTo(theta, outer, y)])), 0.35),
    labels(spec, angles.map(({ value, theta }, i) => ({ text: text(value, i), position: spokeTo(theta, outer * RIM_LABEL, y) }))),
  ]
}

const shells = (spec: FoundationSpec, space: SpaceSpec): ReferenceItem[] => {
  if (space.system === 'polar') { return spec.generate?.axis === 'angle' ? spokes(spec, space) : rings(spec, space) }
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

interface AxisTick { at: number, major: boolean, text?: string }

// On a linear axis the power format reads each tick as an exponent, since an axis over exponents is how a value too
// large for a double is placed.
const axisTicks = (spec: FoundationSpec, axis: AxisSpec): AxisTick[] => {
  const place = (value: number | string, major: boolean, text: string | undefined): AxisTick[] => {
    const at = axisValue(axis, value)
    return at === undefined ? [] : [{ at, major, ...(text !== undefined ? { text } : {}) }]
  }
  const ticks = spec.generate?.ticks
  const listed = spec.generate?.values ?? (axis.scale === 'ordinal' ? axis.order : undefined)
  if (listed) { return listed.flatMap((value, i) => place(value, true, labelFor(spec, i, value))) }
  if (!ticks) { return [] }
  const domain = axis.domain ?? [0, 1]
  const log = axis.scale === 'log', format = ticks.format ?? 'plain'
  const generated = log && (ticks.decades ?? ticks.step === undefined)
    ? decadeTicks(domain, ticks.minor ?? false, TICK_CAP)
    : linearTicks(domain, ticks.step ?? niceStep(domain[1] - domain[0]), TICK_CAP, ticks.minor ?? false)
  const text = (value: number): string => axisText(value, format, log)
  return generated.flatMap(({ value, major }) => place(value, major, major ? text(value) : undefined))
}

// Marks run along another axis the space spreads out, so they show from where the space is seen.
const markAxis = (space: Cartesian, axis: Flat): number => {
  const spread = FLAT.filter((other) => other !== axis).find((other) => { const r = space[other]?.range; return r !== undefined && r[0] !== r[1] })
  return FLAT.indexOf(spread ?? (axis === 'y' ? 'x' : 'y'))
}

const MARK: number = 0.015

const axisLine = (spec: FoundationSpec, space: SpaceSpec): ReferenceItem[] => {
  const axis = spec.generate?.axis
  if (space.system !== 'cartesian' || (axis !== 'x' && axis !== 'y' && axis !== 'z')) { return [] }
  const axisSpec = space[axis]
  if (!axisSpec?.range) { return [] }
  const i = FLAT.indexOf(axis), through = spec.generate?.through
  const across = markAxis(space, axis), size = MARK * extentFor(space).radius, outward = across === 2 ? 1 : -1
  const base = FLAT.map((other) => other === axis ? 0 : crossing(space, other, through)) as Xyz
  const point = (v: number, along: number = 0): Xyz => {
    const p: Xyz = [...base]
    p[i] = v
    p[across] += along
    return p
  }
  const ticks = axisTicks(spec, axisSpec)
  const marks = ticks.map(({ at, major }): Xyz[] => { const half = major ? size : size / 2; return [point(at, -half), point(at, half)] })
  return [
    lines(spec, space, segmentsOf(space, [[point(axisSpec.range[0]), point(axisSpec.range[1])], ...marks]), 0.6),
    labels(spec, ticks.flatMap(({ at, text }) => text === undefined ? [] : [{ text, position: point(at, 2.5 * size * outward) }])),
  ]
}

const within = (axis: AxisSpec, value: number): boolean => {
  if (!axis.domain || axis.scale === 'ordinal' || axis.scale === 'time') { return true }
  const [d0, d1] = axis.domain, slack = Math.abs(d1 - d0) * 1e-9
  return value >= Math.min(d0, d1) - slack && value <= Math.max(d0, d1) + slack
}

// A cartesian axis the space leaves to the layout has no scale, so it takes the value as scene units.
const placeOn = (space: SpaceSpec, on: [SpaceAxis, SpaceAxis] | undefined, pair: [number, number]): Xyz | undefined => {
  if (!on) { return undefined }
  if (space.system === 'cartesian') {
    const p: Xyz = [0, 0, 0]
    for (let k = 0; k < 2; k++) {
      const axis = on[k]
      if (axis !== 'x' && axis !== 'y' && axis !== 'z') { return undefined }
      const spec = space[axis]
      if (spec && !within(spec, pair[k])) { return undefined }
      const v = spec ? axisValue(spec, pair[k]) : pair[k]
      if (v === undefined) { return undefined }
      p[FLAT.indexOf(axis)] = v
    }
    return p
  }
  if (space.system === 'polar') {
    const r = on.indexOf('radius'), a = on.indexOf('angle')
    if (r < 0 || a < 0 || !within(space.radius, pair[r]) || (space.angle && !within(space.angle, pair[a]))) { return undefined }
    const radius = axisValue(space.radius, pair[r]), theta = angleOf(space, pair[a])
    return radius === undefined || theta === undefined ? undefined : spokeTo(theta, radius, extentFor(space).centre[1])
  }
  return undefined
}

// A polyline breaks where a point cannot be placed, rather than joining across the gap.
const valueLines = (space: SpaceSpec, on: [SpaceAxis, SpaceAxis] | undefined, flat: number[]): Xyz[][] => {
  const out: Xyz[][] = [[]]
  for (let i = 0; i + 1 < flat.length; i += 2) {
    const at = placeOn(space, on, [flat[i], flat[i + 1]])
    if (at) { out[out.length - 1].push(at) } else if (out[out.length - 1].length) { out.push([]) }
  }
  return out.filter((line) => line.length > 1)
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
 *              primitives, its loaded asset (an image's is its URL). Lines and labels in a cartesian or polar space
 *              read their asset's pairs as values of the axes `generate.on` names. A primitive that does not fit the
 *              space gives nothing.
 */

export const generate = (spec: FoundationSpec, space: SpaceSpec, asset?: unknown): ReferenceItem[] => {
  switch (spec.primitive) {
    case 'surface': return surface(spec, space)
    case 'grid': return grid(spec, space)
    case 'shells': return shells(spec, space)
    case 'bands': return bands(spec, space)
    case 'axis': return axisLine(spec, space)
    case 'lines': {
      const flats = (asset as LineAsset | undefined)?.lines ?? []
      const polylines = space.system === 'spherical'
        ? flats.map((flat) => geoLine(space, flat.flatMap((_v, i) => i % 2 ? [] : [[flat[i], flat[i + 1]] as [number, number]])))
        : flats.flatMap((flat) => valueLines(space, spec.generate?.on, flat))
      return [lines(spec, space, segmentsOf(space, polylines), 0.7, true)]
    }
    case 'areas': return areas(spec, space, asset as AreaAsset | undefined)
    case 'image': return image(spec, space, asset)
    case 'labels': {
      const items = ((asset as LabelAsset | undefined)?.labels ?? []).flatMap(({ text, lon, lat, at }) => {
        const position = space.system === 'spherical'
          ? lon !== undefined && lat !== undefined ? project(space, lon, lat) : undefined
          : at ? placeOn(space, spec.generate?.on, at) : undefined
        return position ? [{ text, position }] : []
      })
      return [labels(spec, items)]
    }
  }
}
