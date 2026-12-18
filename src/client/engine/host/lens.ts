import type { Vec3 } from './aim'

export interface Pose {
  position: Vec3
  target: Vec3
}

// Below this share of the canvas left uncovered, the camera centres on the whole canvas.
const MIN_UNCOVERED: number = 0.25

const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]

const easeInOut = (t: number): number => t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2

export const between = (from: Pose, to: Pose, t: number): Pose => {
  const k = easeInOut(Math.min(1, Math.max(0, t)))
  return { position: lerp(from.position, to.position, k), target: lerp(from.target, to.target, k) }
}

export interface Lens {
  fov: number
  zoom: number
  filmGauge: number
}

type Cover = { left: number, right: number }

type Size = { width: number, height: number }

// What the camera treats as covered: nothing, when the panels would leave too little of the canvas.
export const visibleCover = (covered: Cover, size: Size): Cover => {
  const left = Math.max(0, covered.left), right = Math.max(0, covered.right)
  return size.width > 0 && size.width - left - right >= MIN_UNCOVERED * size.width ? { left, right } : { left: 0, right: 0 }
}

// The three.js PerspectiveCamera filmOffset that centres the camera between the covered sides.
export const filmOffsetFor = (covered: Cover, size: Size, lens: Lens): number => {
  const { width, height } = size
  if (width <= 0 || height <= 0) { return 0 }
  const { left, right } = visibleCover(covered, size)
  if (left === right) { return 0 }
  const aspect = width / height, shift = (left - right) / width
  return -shift * aspect * Math.tan(lens.fov * Math.PI / 360) / lens.zoom * lens.filmGauge * Math.min(aspect, 1)
}
