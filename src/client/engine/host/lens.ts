import type { Vec3 } from './aim'

export interface Pose {
  position: Vec3
  target: Vec3
}

// Below this share of the canvas left uncovered, the camera centres on the whole canvas.
const MIN_UNCOVERED: number = 0.25

const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

const easeInOut = (t: number): number => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

// Part way from one pose to another, eased at both ends; `t` from 0 to 1.
export const between = (from: Pose, to: Pose, t: number): Pose => {
  const k = easeInOut(Math.min(1, Math.max(0, t)))
  return { position: lerp(from.position, to.position, k), target: lerp(from.target, to.target, k) }
}

export interface Lens {
  fov: number
  zoom: number
  filmGauge: number
}

/**
 * filmOffsetFor
 *
 * @description The three.js PerspectiveCamera filmOffset that puts the camera's centre at the middle of the canvas left
 *              uncovered by `left` and `right` CSS pixels at its sides. Zero when too little would be left.
 */

export const filmOffsetFor = (covered: { left: number, right: number }, size: { width: number, height: number }, lens: Lens): number => {
  const { width, height } = size
  if (width <= 0 || height <= 0) { return 0 }
  const left = Math.max(0, covered.left), right = Math.max(0, covered.right)
  if (width - left - right < MIN_UNCOVERED * width) { return 0 }
  const aspect = width / height, shift = (left - right) / width
  return -shift * aspect * Math.tan(lens.fov * Math.PI / 360) / lens.zoom * lens.filmGauge * Math.min(aspect, 1)
}
