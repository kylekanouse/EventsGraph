export interface Point { x: number, y: number, z: number }

export interface PanelPlacement {
  position: Point
  // Rotation about the vertical axis that turns the panel's front toward the viewer.
  yaw: number
  scale: number
}

export interface PlacementRules {
  minDistance: number
  maxDistance: number
  // No panel is ever closer than this, whatever else applies.
  nearest: number
  // Pitch window in degrees: negative is below the horizon.
  lowestPitch: number
  highestPitch: number
  // Half the horizontal field the panel must stay inside, in degrees.
  halfField: number
  // The panel's height at scale 1, in metres, and the angular height it may take, in degrees.
  height: number
  minAngle: number
  maxAngle: number
}

export const PANEL_RULES: PlacementRules = {
  minDistance: 1, maxDistance: 3, nearest: 0.75,
  lowestPitch: -35, highestPitch: 10,
  halfField: 20.5,
  height: 0.5, minAngle: 12, maxAngle: 28,
}

const DEG = Math.PI / 180

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v))

// The smallest signed difference between two angles, in radians.
const angleDelta = (a: number, b: number): number => Math.atan2(Math.sin(a - b), Math.cos(a - b))

// Yaw of a horizontal direction, measured so that 0 looks down -z, as an A-Frame camera does.
const yawOf = (dx: number, dz: number): number => Math.atan2(-dx, -dz)

export const faceYaw = (from: Point, toward: Point): number => Math.atan2(toward.x - from.x, toward.z - from.z)

/**
 * placePanel
 *
 * @description Where a details panel goes: toward the node, but within 1 to 3 m of the viewer and never under
 *              0.75 m, between 35° below and 10° above the horizon, inside the central field of view, at an angular
 *              size between the limits, turned about the vertical axis only to face the viewer.
 */

export const placePanel = (camera: Point, cameraYaw: number, node: Point, nodeRadius: number, rules: PlacementRules = PANEL_RULES): PanelPlacement => {

  const dx = node.x - camera.x, dy = node.y - camera.y, dz = node.z - camera.z
  const horizontal = Math.hypot(dx, dz)
  const toward = horizontal > 1e-6 ? yawOf(dx, dz) : cameraYaw
  const yaw = cameraYaw + clamp(angleDelta(toward, cameraYaw), -rules.halfField * DEG, rules.halfField * DEG)
  const pitch = clamp(Math.atan2(dy, Math.max(horizontal, 1e-6)), rules.lowestPitch * DEG, rules.highestPitch * DEG)

  const reach = Math.hypot(dx, dy, dz) - nodeRadius
  const distance = Math.max(rules.nearest, clamp(reach, rules.minDistance, rules.maxDistance))

  const across = Math.cos(pitch) * distance
  const position = {
    x: camera.x - Math.sin(yaw) * across,
    y: camera.y + Math.sin(pitch) * distance,
    z: camera.z - Math.cos(yaw) * across,
  }

  const angle = 2 * Math.atan(rules.height / (2 * distance)) / DEG
  const wanted = clamp(angle, rules.minAngle, rules.maxAngle)
  const scale = (2 * distance * Math.tan(wanted * DEG / 2)) / rules.height

  return { position, yaw: faceYaw(position, camera), scale }
}

// The camera's yaw from its world direction, in the same convention as placePanel.
export const cameraYawOf = (direction: Point): number => yawOf(direction.x, direction.z)
