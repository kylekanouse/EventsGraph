import type { AxisKey } from '../../viewmodel/views'
import { CompleteView as ViewSpec, SpaceSpec } from '../../../contract'

export type V3 = [number, number, number]

export interface CameraPose {
  position: V3
  // Where the camera looks, and its up, as unit vectors.
  forward: V3
  up: V3
}

const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]

const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]

const unit = (a: V3): V3 => {
  const n = Math.hypot(...a)
  return n ? [a[0] / n, a[1] / n, a[2] / n] : [0, 0, 0]
}

// North where the camera looks: on a globe, the tangent towards the pole at the point beneath the camera, which has
// no direction over a pole.
const northAt = (space: SpaceSpec, camera: CameraPose): V3 | undefined => {
  if (space.system !== 'spherical') { return undefined }
  if (space.projection === 'table') { return [0, 0, -1] }
  const [x, y, z] = unit(camera.position)
  if (!x && !y && !z) { return undefined }
  const phi = Math.asin(Math.max(-1, Math.min(1, y))), lambda = Math.atan2(x, z)
  if (Math.cos(phi) < 0.02) { return undefined }
  return [-Math.sin(phi) * Math.sin(lambda), Math.cos(phi), -Math.sin(phi) * Math.cos(lambda)]
}

/**
 * northBearing
 *
 * @description Where north points on screen, in degrees clockwise from straight up; undefined where the space has
 *              no north, or north points along the line of sight.
 */

export const northBearing = (space: SpaceSpec, camera: CameraPose): number | undefined => {
  const north = northAt(space, camera)
  if (!north) { return undefined }
  const right = unit(cross(camera.forward, camera.up)), up = unit(cross(right, camera.forward))
  const across = dot(north, right), along = dot(north, up)
  if (Math.hypot(across, along) < 0.05) { return undefined }
  return ((Math.atan2(across, along) * 180 / Math.PI) + 360) % 360
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v))

/**
 * axisKeyOf
 *
 * @description A key to the radius axis of a spherical view, such as depth: ticks at the top and bottom of its
 *              domain and at the values its shells or bands mark.
 */

export const axisKeyOf = (view: ViewSpec | undefined): AxisKey | undefined => {
  const space = view?.space
  if (space?.system !== 'spherical' || !space.radius?.domain) { return undefined }
  const { domain, label, unit: u } = space.radius
  const marked = (view?.foundation ?? []).filter((spec) => spec.primitive === 'shells' || (spec.primitive === 'bands' && spec.generate?.axis === 'radius'))
    .flatMap((spec) => (spec.generate?.values ?? []).filter((v): v is number => typeof v === 'number'))
  const values = [...new Set([domain[0], ...marked, domain[1]])].sort((a, b) => a - b)
  return {
    label: label ?? space.radius.property ?? space.radius.coordinate ?? '',
    ticks: values.map((v) => ({ label: u ? `${v} ${u}` : String(v), at: clamp01((v - domain[0]) / (domain[1] - domain[0])) })),
  }
}
