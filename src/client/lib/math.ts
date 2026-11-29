// Maps val from [min, max] onto [0, 1], clamped.
export const normalize = (val: number, max: number, min: number): number => Math.max(0, Math.min(1, (val - min) / (max - min)))

export interface Vec3 { x: number, y: number, z: number }

// How far from a sphere's centre a camera with this vertical field of view sees all of it, with a margin.
export const fitDistance = (radius: number, fovDeg: number, margin: number = 1.1): number =>
  margin * radius / Math.sin(Math.min(170, Math.max(10, fovDeg)) * Math.PI / 360)

// Where to move the camera rig so the camera, which may have flown away from the rig's origin, ends up `distance`
// in front of `point`, still looking along `forward` (a unit vector).
export const rigPositionFacing = (rig: Vec3, camera: Vec3, forward: Vec3, point: Vec3, distance: number): Vec3 => ({
  x: rig.x + point.x - forward.x * distance - camera.x,
  y: rig.y + point.y - forward.y * distance - camera.y,
  z: rig.z + point.z - forward.z * distance - camera.z,
})
