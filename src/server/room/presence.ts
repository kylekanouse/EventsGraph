import { z } from '../../contract/zod'

// Scene units; generous for the scene's size, small enough to refuse nonsense.
const MAX_COORDINATE: number = 100000

const Vec3 = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()])
  .refine((v) => v.every((c) => Math.abs(c) <= MAX_COORDINATE), 'coordinate out of range')

const Quat = z.tuple([z.number().finite(), z.number().finite(), z.number().finite(), z.number().finite()])
  .refine((q) => q.every((c) => Math.abs(c) <= 1.0001), 'not a unit quaternion')

const Transform = z.object({ p: Vec3, q: Quat }).strict()

// World-space poses: the scene's origin is the room's shared origin.
export const PoseSchema = z.object({ head: Transform, left: Transform.optional(), right: Transform.optional() }).strict()

export const RoomIdSchema = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'room names are 1 to 40 lowercase letters, digits or dashes')

export const JoinRoomSchema = z.object({
  room: RoomIdSchema,
  name: z.string().max(200).optional(),
}).strict()

export type Pose = z.infer<typeof PoseSchema>

export const PARTICIPANT_COLORS: readonly string[] = ['#ff7f50', '#40c4ff', '#ffd740', '#b388ff', '#69f0ae', '#ff4081', '#e0e0e0', '#ffab40']

// Display names are shown to others; control characters are removed and the length bounded.
export const cleanName = (name: string | undefined, fallback: string): string => {
  const cleaned = [...(name || '')].filter((c) => c.charCodeAt(0) > 0x1f && c.charCodeAt(0) !== 0x7f).join('').trim().slice(0, 40)
  return cleaned || fallback
}
