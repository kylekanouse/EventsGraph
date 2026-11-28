export type Vec3 = [number, number, number]
export type Quat = [number, number, number, number]

export interface Transform {
  p: Vec3
  q: Quat
}

// World-space poses: the scene's origin is the room's shared origin.
export interface Pose {
  head: Transform
  left?: Transform
  right?: Transform
}

export interface Participant {
  id: string
  name: string
  color: string
  pose?: Pose
}
