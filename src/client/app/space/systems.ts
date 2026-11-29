import type { AxisConstraint, PullTarget, WorldTransform } from '../../engine/scene/SceneRenderer'
import { axisValue } from './scales'
import { AxisSpec, CompleteView as ViewSpec, Pose, SpaceSpec } from '../../../contract'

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

const radiusFraction = (axis: AxisSpec | undefined, attrs: Record<string, unknown>): number => {
  const r = axis ? axisValue(axis, attrs[axis.property]) : undefined
  return r === undefined ? 1 : Math.max(0.05, r)
}

/**
 * place
 *
 * @description Where a node goes in a space, from its attrs. A spherical space pins all three axes from latitude,
 *              longitude and a radius fraction: on a globe facing +z at centreLon, or on a table (x east, z south,
 *              y down into depth). A cartesian space pins or pulls each mapped axis and leaves the rest to the
 *              layout. Undefined when the space cannot place the node.
 */

export const place = (space: SpaceSpec, attrs: Record<string, unknown> | undefined): Placement | undefined => {

  const a = attrs ?? {}

  if (space.system === 'spherical') {
    const lat = axisValue({ ...space.lat, range: undefined }, a[space.lat.property])
    const lon = axisValue({ ...space.lon, range: undefined }, a[space.lon.property])
    if (lat === undefined || lon === undefined) { return undefined }
    const r = radiusFraction(space.radius, a), lambda = wrapDegrees(lon - (space.centreLon ?? 0)) * DEG, phi = lat * DEG
    if (space.projection === 'table') {
      return { constrain: { x: lambda * SPHERE_RADIUS, y: (r - 1) * SPHERE_RADIUS, z: -phi * SPHERE_RADIUS } }
    }
    const R = r * SPHERE_RADIUS
    return { constrain: { x: R * Math.cos(phi) * Math.sin(lambda), y: R * Math.sin(phi), z: R * Math.cos(phi) * Math.cos(lambda) } }
  }

  const constrain: AxisConstraint = {}, pull: PullTarget = {}
  let placed = false
  ;(['x', 'y', 'z'] as const).forEach((axis) => {
    const spec = space[axis]
    const value = spec ? axisValue(spec, a[spec.property]) : undefined
    if (spec === undefined || value === undefined) { return }
    placed = true
    if (spec.constraint === 'pull') { pull[axis] = value } else { constrain[axis] = value }
  })
  if (!placed) { return undefined }
  return Object.keys(pull).length ? { constrain, pull } : { constrain }
}

// A space that pins axes must not be re-centred by the layout.
export const pinsAxes = (space: SpaceSpec): boolean =>
  space.system === 'spherical' || (['x', 'y', 'z'] as const).some((axis) => space[axis] && space[axis]?.constraint !== 'pull')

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
  const half: [number, number, number] = [axisHalf(space.x), axisHalf(space.y), axisHalf(space.z)]
  const radius = Math.max(Math.hypot(...half), SPHERE_RADIUS / 2)
  return { half, centre: [axisCentre(space.x), axisCentre(space.y), axisCentre(space.z)], radius }
}

const fitDistance = (radius: number, fovDeg: number): number => 1.1 * radius / Math.sin(fovDeg * Math.PI / 360)

/**
 * desktopHome
 *
 * @description The view's desktop home pose, or one that fits its extent: a globe or a cartesian space seen
 *              straight on, a table seen from above and in front.
 */

export const desktopHome = (view: ViewSpec, fovDeg: number = 80): Pose => {
  if (view.home?.desktop) { return view.home.desktop }
  const extent = extentOf(view.space)
  const [cx, cy, cz] = extent.centre
  if (view.space.system === 'spherical' && view.space.projection === 'table') {
    const d = fitDistance(extent.half[0] * 0.8, fovDeg), elevation = 55 * DEG
    return { position: [cx, cy + d * Math.sin(elevation), cz + d * Math.cos(elevation)], target: [cx, cy, cz] }
  }
  return { position: [cx, cy, cz + fitDistance(extent.radius, fovDeg)], target: [cx, cy, cz] }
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
  const table = view.space.system === 'spherical' && view.space.projection === 'table'
  const height = view.scale?.height ?? (table ? 1.0 : 1.2)
  const forward = Math.max(0.6, extent.half[2] * scale + 0.3)
  const [cx, cy, cz] = table ? [0, 0, 0] : extent.centre
  return { position: [-cx * scale, height - cy * scale, -forward - cz * scale], yaw: 0, scale }
}
