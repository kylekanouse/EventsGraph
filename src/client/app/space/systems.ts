import type { AxisConstraint, PullTarget, WorldTransform } from '../../engine/scene/SceneRenderer'
import { axisInverse, axisValue } from './scales'
import { AxisSpec, CompleteView as ViewSpec, Coordinate, Pose, SpaceSpec } from '../../../contract'

// Where a node is by coordinate, as its type's position fields say; an axis that names a coordinate reads this.
export type Coordinates = Partial<Record<Coordinate, number>>

const read = (axis: AxisSpec, a: Record<string, unknown>, c: Coordinates | undefined): unknown =>
  axis.coordinate ? c?.[axis.coordinate] : axis.property !== undefined ? a[axis.property] : undefined

// The size of a spherical space in scene units: the globe's radius, and the scale of the table's map.
export const SPHERE_RADIUS: number = 260

const DEG: number = Math.PI / 180

export interface Placement {
  constrain: AxisConstraint
  pull?: PullTarget
}

export interface Extent {
  // Half-sizes of the space's bounding box, centred on its origin; the table's surface is y = 0.
  half: [number, number, number]
  centre: [number, number, number]
  radius: number
}

const wrapDegrees = (deg: number): number => ((deg + 180) % 360 + 360) % 360 - 180

// Without an angle to pin, a ring is held only by a pull, which must outweigh the links that draw nodes inwards.
const RING_PIN_STRENGTH: number = 1

const RING_PULL_STRENGTH: number = 0.15

const polar = (space: Extract<SpaceSpec, { system: 'polar' }>, a: Record<string, unknown>, c: Coordinates | undefined): Placement | undefined => {
  const r = axisValue(space.radius, read(space.radius, a, c))
  if (r === undefined) { return undefined }
  const height = space.height ? axisValue(space.height, read(space.height, a, c)) ?? 0 : 0
  const angle = space.angle ? axisValue(space.angle, read(space.angle, a, c)) : undefined
  if (angle !== undefined || Math.abs(r) < 1e-6) {
    const theta = (angle ?? 0) * DEG
    return { constrain: { x: r * Math.sin(theta), y: height, z: -r * Math.cos(theta) } }
  }
  return { constrain: { y: height }, pull: { radius: Math.hypot(r, height), strength: space.radius.constraint === 'pull' ? RING_PULL_STRENGTH : RING_PIN_STRENGTH } }
}

const radiusFraction = (axis: AxisSpec | undefined, attrs: Record<string, unknown>, c: Coordinates | undefined): number => {
  const r = axis ? axisValue(axis, read(axis, attrs, c)) : undefined
  return r === undefined ? 1 : Math.max(0.05, r)
}

/**
 * place
 *
 * @description Where a node goes in a space, from its attrs. A spherical space pins all three axes from latitude,
 *              longitude and a radius fraction: on a globe facing +z at centreLon, or on a table (x east, z south,
 *              y down into depth). A polar space holds a node on its ring in the horizontal plane: pinned
 *              outright when an angle is mapped, otherwise by a strong pull with the angle left to the layout. A
 *              cartesian space pins or pulls each mapped axis and leaves the rest to the layout. Undefined when the
 *              space cannot place the node. Axes that name a coordinate read `coordinates`.
 */

export const place = (space: SpaceSpec, attrs: Record<string, unknown> | undefined, coordinates?: Coordinates): Placement | undefined => {

  const a = attrs ?? {}

  if (space.system === 'spherical') {
    const lat = axisValue({ ...space.lat, range: undefined }, read(space.lat, a, coordinates))
    const lon = axisValue({ ...space.lon, range: undefined }, read(space.lon, a, coordinates))
    if (lat === undefined || lon === undefined) { return undefined }
    const r = radiusFraction(space.radius, a, coordinates), lambda = wrapDegrees(lon - (space.centreLon ?? 0)) * DEG, phi = lat * DEG
    if (space.projection === 'table') {
      return { constrain: { x: lambda * SPHERE_RADIUS, y: (r - 1) * SPHERE_RADIUS, z: -phi * SPHERE_RADIUS } }
    }
    const R = r * SPHERE_RADIUS
    return { constrain: { x: R * Math.cos(phi) * Math.sin(lambda), y: R * Math.sin(phi), z: R * Math.cos(phi) * Math.cos(lambda) } }
  }

  if (space.system === 'polar') { return polar(space, a, coordinates) }

  const constrain: AxisConstraint = {}, pull: PullTarget = {}
  let placed = false
  ;(['x', 'y', 'z'] as const).forEach((axis) => {
    const spec = space[axis]
    const value = spec ? axisValue(spec, read(spec, a, coordinates)) : undefined
    if (spec === undefined || value === undefined) { return }
    placed = true
    if (spec.constraint === 'pull') { pull[axis] = value } else { constrain[axis] = value }
  })
  if (!placed) { return undefined }
  return Object.keys(pull).length ? { constrain, pull } : { constrain }
}

// A space that pins axes must not be re-centred by the layout.
export const pinsAxes = (space: SpaceSpec): boolean =>
  space.system !== 'cartesian' || (['x', 'y', 'z'] as const).some((axis) => space[axis] && space[axis]?.constraint !== 'pull')

const pinnedToRange = (spec: AxisSpec): boolean => spec.constraint !== 'pull' && spec.range !== undefined

// A radius outside 0 to 1 puts nodes beyond the globe or table the extent describes.
const withinSphere = (radius: AxisSpec | undefined): boolean =>
  !radius || (radius.range !== undefined && Math.min(...radius.range) >= 0 && Math.max(...radius.range) <= 1)

/**
 * pinnedToExtent
 *
 * @description Whether the space puts every node it places inside its extent on all three axes, so where they go is
 *              known from the view alone: a globe or table whose radius stays within the surface, a polar disc with an
 *              angle and a radius range, or a cartesian space that pins x, y and z to ranges.
 */

export const pinnedToExtent = (space: SpaceSpec): boolean => {
  if (space.system === 'spherical') { return withinSphere(space.radius) }
  if (space.system === 'polar') { return space.angle !== undefined && space.radius.range !== undefined && (!space.height || space.height.range !== undefined) }
  return [space.x, space.y, space.z].every((axis) => axis !== undefined && pinnedToRange(axis))
}

const axisHalf = (spec: AxisSpec | undefined): number => {
  if (!spec?.range) { return 0 }
  return Math.abs(spec.range[1] - spec.range[0]) / 2
}

const axisCentre = (spec: AxisSpec | undefined): number => spec?.range ? (spec.range[0] + spec.range[1]) / 2 : 0

export const extentOf = (space: SpaceSpec): Extent => {
  if (space.system === 'spherical') {
    if (space.projection === 'table') {
      const depth = (1 - Math.min(1, ...(space.radius?.range ?? [1]))) * SPHERE_RADIUS
      const half: [number, number, number] = [Math.PI * SPHERE_RADIUS, depth / 2, Math.PI * SPHERE_RADIUS / 2]
      return { half, centre: [0, -depth / 2, 0], radius: Math.hypot(...half) }
    }
    return { half: [SPHERE_RADIUS, SPHERE_RADIUS, SPHERE_RADIUS], centre: [0, 0, 0], radius: SPHERE_RADIUS }
  }
  if (space.system === 'polar') {
    const outer = Math.max(...(space.radius.range ?? [0, SPHERE_RADIUS / 2]).map(Math.abs), 1)
    const half: [number, number, number] = [outer, axisHalf(space.height), outer]
    return { half, centre: [0, axisCentre(space.height), 0], radius: Math.hypot(...half) }
  }
  const half: [number, number, number] = [axisHalf(space.x), axisHalf(space.y), axisHalf(space.z)]
  const radius = Math.max(Math.hypot(...half), SPHERE_RADIUS / 2)
  return { half, centre: [axisCentre(space.x), axisCentre(space.y), axisCentre(space.z)], radius }
}

// A table, a polar disc and a cartesian space much wider than it is tall are seen from above and set down like a
// tabletop.
const flat = (space: SpaceSpec): boolean => {
  if (space.system === 'polar') { return true }
  if (space.system === 'spherical') { return space.projection === 'table' }
  const [hx, hy, hz] = extentOf(space).half
  return hx > 0 && hz > 0 && hy < 0.25 * Math.max(hx, hz)
}

// `aspect` is the visible area's width over its height; narrower than tall, the horizontal angle is the tighter one.
const fitDistance = (radius: number, fovDeg: number, aspect: number): number => {
  const vertical = fovDeg * Math.PI / 360, horizontal = Math.atan(Math.tan(vertical) * aspect)
  return 1.1 * radius / Math.sin(Math.min(vertical, horizontal))
}

/**
 * desktopHome
 *
 * @description The view's desktop home pose, or one that fits its extent: a globe or a tall cartesian space seen
 *              straight on, a table, a polar disc or a flat cartesian space seen from above and in front. A view
 *              whose home is `fit` starts here until what it shows is framed (`fitPose`), and stays here when its
 *              space is pinned to its extent (`pinnedToExtent`).
 */

export const desktopHome = (view: ViewSpec, fovDeg: number = 80, aspect: number = 1): Pose => {
  if (view.home?.desktop && view.home.desktop !== 'fit') { return view.home.desktop }
  const extent = extentOf(view.space)
  const [cx, cy, cz] = extent.centre
  if (flat(view.space)) {
    const d = fitDistance(extent.half[0] * (view.space.system === 'polar' ? 1 : 0.8), fovDeg, aspect), elevation = 55 * DEG
    return { position: [cx, cy + d * Math.sin(elevation), cz + d * Math.cos(elevation)], target: [cx, cy, cz] }
  }
  return { position: [cx, cy, cz + fitDistance(extent.radius, fovDeg, aspect)], target: [cx, cy, cz] }
}

// The smallest sphere framed, so one node or a tight cluster does not fill the screen.
const FIT_MIN_RADIUS: number = 20

/**
 * fitPose
 *
 * @description A pose that frames the bounding sphere of the given nodes, each with its radius, seen straight on.
 *              Undefined when there are none.
 */

type Drawn = ReadonlyArray<{ position: [number, number, number], radius: number }>

// Around the middle of the nodes' box, wide enough for each node and at least FIT_MIN_RADIUS.
const boundingSphere = (nodes: Drawn): { centre: [number, number, number], radius: number } | undefined => {
  if (!nodes.length) { return undefined }
  const low = [Infinity, Infinity, Infinity], high = [-Infinity, -Infinity, -Infinity]
  nodes.forEach(({ position, radius }) => position.forEach((v, i) => { low[i] = Math.min(low[i], v - radius); high[i] = Math.max(high[i], v + radius) }))
  const centre = low.map((v, i) => (v + high[i]) / 2) as [number, number, number]
  const radius = Math.max(FIT_MIN_RADIUS, ...nodes.map(({ position, radius: r }) => Math.hypot(position[0] - centre[0], position[1] - centre[1], position[2] - centre[2]) + r))
  return { centre, radius }
}

export const fitPose = (nodes: Drawn, fovDeg: number = 80, aspect: number = 1): Pose | undefined => {
  const sphere = boundingSphere(nodes)
  if (!sphere) { return undefined }
  const { centre, radius } = sphere
  return { position: [centre[0], centre[1], centre[2] + fitDistance(radius, fovDeg, aspect)], target: centre }
}

export interface CameraBounds {
  centre: [number, number, number]
  radius: number
}

// How far from the bounds' centre the camera may stand, in radii: far enough to see the whole space from outside it.
const CAMERA_REACH: number = 4

/**
 * cameraBounds
 *
 * @description Where an agent may put the camera: the view's extent, or, without a view, the sphere around what is
 *              visible. Undefined without a view and with nothing visible.
 */

export const cameraBounds = (view: ViewSpec | undefined, nodes: Drawn): CameraBounds | undefined => {
  if (view) {
    const extent = extentOf(view.space)
    return { centre: extent.centre, radius: extent.radius }
  }
  return boundingSphere(nodes)
}

const within = (point: [number, number, number], centre: [number, number, number], limit: number): [number, number, number] => {
  const offset = point.map((v, i) => v - centre[i]), distance = Math.hypot(...offset)
  return distance <= limit ? point : offset.map((v, i) => centre[i] + v * limit / distance) as [number, number, number]
}

// The target inside the bounds, the position within CAMERA_REACH radii of their centre, and never the same point.
export const clampCamera = (pose: Pose, bounds: CameraBounds): Pose => {
  const target = within(pose.target, bounds.centre, bounds.radius)
  let position = within(pose.position, bounds.centre, bounds.radius * CAMERA_REACH)
  if (Math.hypot(position[0] - target[0], position[1] - target[1], position[2] - target[2]) < 1e-6) { position = [target[0], target[1], target[2] + bounds.radius] }
  return { position, target }
}

const DEFAULT_METRES: number = 1.5

/**
 * headsetTransform
 *
 * @description How the scene sits in the room in a headset: scaled so the extent's widest side is `scale.metres`
 *              across, in front of the viewer, with a table's surface (or a globe's or cartesian space's centre) at
 *              `scale.height`.
 */

export const headsetTransform = (view: ViewSpec): WorldTransform => {
  const extent = extentOf(view.space)
  const widest = 2 * Math.max(extent.half[0], extent.half[2], view.space.system === 'cartesian' ? extent.half[1] : 0, 1)
  const scale = (view.scale?.metres ?? DEFAULT_METRES) / widest
  const table = flat(view.space)
  const height = view.scale?.height ?? (table ? 1.0 : 1.2)
  const forward = Math.max(0.6, extent.half[2] * scale + 0.3)
  const [cx, cy, cz] = table && view.space.system === 'spherical' ? [0, 0, 0] : extent.centre
  return { position: [-cx * scale, height - cy * scale, -forward - cz * scale], yaw: 0, scale }
}

export type PlaneAxis = 'x' | 'y' | 'z'

export interface Plane {
  axis: PlaneAxis
  at: number
}

/**
 * flatPlane
 *
 * @description The plane a flat space lies in, where a point the viewer chooses can be read back as values: a polar
 *              disc's horizontal plane, or a cartesian space whose one axis is pinned with a range of no width.
 *              Undefined for a space with depth, where one click cannot say how far away the viewer meant.
 */

export const flatPlane = (space: SpaceSpec): Plane | undefined => {
  if (space.system === 'polar') { return { axis: 'y', at: extentOf(space).centre[1] } }
  if (space.system !== 'cartesian') { return undefined }
  const flat = (['x', 'y', 'z'] as const).filter((axis) => { const r = space[axis]?.range; return space[axis]?.constraint !== 'pull' && r !== undefined && r[0] === r[1] })
  return flat.length === 1 ? { axis: flat[0], at: (space[flat[0]]?.range as [number, number])[0] } : undefined
}

export type SpaceValues = Partial<Record<'x' | 'y' | 'z' | 'radius' | 'angle', number>>

/**
 * unplace
 *
 * @description What a point in a flat space stands for, in each axis's own units: the inverse of place() for
 *              cartesian and polar spaces. An axis left to the layout, or ordinal, gives no value.
 */

export const unplace = (space: SpaceSpec, point: [number, number, number]): SpaceValues => {
  const out: SpaceValues = {}
  if (space.system === 'cartesian') {
    ;(['x', 'y', 'z'] as const).forEach((axis, i) => {
      const spec = space[axis]
      const value = spec ? axisInverse(spec, point[i]) : undefined
      if (value !== undefined) { out[axis] = value }
    })
  }
  if (space.system === 'polar') {
    const [x, , z] = point
    const radius = axisInverse(space.radius, Math.hypot(x, z))
    if (radius !== undefined) { out.radius = radius }
    const degrees = ((Math.atan2(x, -z) / DEG) + 360) % 360
    const angle = space.angle ? axisInverse(space.angle, degrees) : degrees
    if (angle !== undefined) { out.angle = angle }
  }
  return out
}
