import type { WorldTransform } from '../scene/SceneRenderer'

export type Point = [number, number, number]

export interface GrabStart {
  world: WorldTransform
  hands: Point[]
}

const MIN_SCALE_RATIO: number = 0.05

const MAX_SCALE_RATIO: number = 20

const midpoint = (hands: Point[]): Point => {
  const n = hands.length
  return [0, 1, 2].map((i) => hands.reduce((sum, hand) => sum + hand[i], 0) / n) as Point
}

const spread = (hands: Point[]): number => Math.hypot(hands[1][0] - hands[0][0], hands[1][2] - hands[0][2])

const heading = (hands: Point[]): number => Math.atan2(hands[1][2] - hands[0][2], hands[1][0] - hands[0][0])

/**
 * grabbed
 *
 * @description The world transform while hands hold it. One hand moves the world with it. Two hands also turn it
 *              about the vertical and scale it by how far apart they move, keeping the point between them fixed
 *              under them. Hands are in world coordinates; a change in how many hands hold it starts a new grab.
 */

export const grabbed = (start: GrabStart, hands: Point[]): WorldTransform => {

  if (!hands.length || hands.length !== start.hands.length) { return start.world }

  const from = midpoint(start.hands), to = midpoint(hands)
  let ratio = 1, turn = 0
  if (hands.length >= 2) {
    const before = spread(start.hands)
    ratio = before > 1e-6 ? Math.min(MAX_SCALE_RATIO, Math.max(MIN_SCALE_RATIO, spread(hands) / before)) : 1
    turn = heading(hands) - heading(start.hands)
  }

  const [px, py, pz] = start.world.position
  const ox = px - from[0], oy = py - from[1], oz = pz - from[2]
  // A turn by θ about +y, written for three.js's rotation.y, which turns +x towards -z.
  const cos = Math.cos(-turn), sin = Math.sin(-turn)
  return {
    position: [to[0] + ratio * (cos * ox + sin * oz), to[1] + ratio * oy, to[2] + ratio * (-sin * ox + cos * oz)],
    yaw: start.world.yaw - turn,
    scale: start.world.scale * ratio,
  }
}

// Where a ray from a controller meets the floor, or undefined when it points level or up, or too far away.
export const floorHit = (origin: Point, direction: Point, maxDistance: number = 30): Point | undefined => {
  if (direction[1] >= -1e-3) { return undefined }
  const t = -origin[1] / direction[1]
  if (t < 0 || t > maxDistance) { return undefined }
  return [origin[0] + direction[0] * t, 0, origin[2] + direction[2] * t]
}
