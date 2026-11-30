export type Vec3 = [number, number, number]

// Pitch and yaw that turn a camera, which looks down -z, from `from` towards `to`.
export const aimAt = (from: Vec3, to: Vec3): { pitch: number, yaw: number } => {
  const dx = to[0] - from[0], dy = to[1] - from[1], dz = to[2] - from[2]
  return { pitch: Math.atan2(dy, Math.hypot(dx, dz)), yaw: Math.atan2(-dx, -dz) }
}
