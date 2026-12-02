import { Color } from 'three'
import { normalize } from '../../lib/math'
import {
  ActivityContext, ActivityInstruction, LinkInstruction, NodeInstruction, Rgb, SceneActivity, SceneEncoding, SceneLink,
  SceneNode,
} from '../scene/SceneRenderer'

export const ICON_SIZE: number = 12

// A particle crosses its link in about 100 frames at 60 frames per second.
export const ACTIVITY_DURATION_MS: number = 1600

const DEFAULT_RADIUS: number = 10,
      PARTICLE_RADIUS: number = 2

const toRgb = (style: string, color: Color = new Color()): Rgb => {
  color.setStyle(style)
  return [color.r, color.g, color.b]
}

// What an identity looks like: a function of the value alone, which the viewer builds from its theme.
export type IdentityColour = (value: unknown) => Rgb

// Without a theme every identity is one neutral, until the viewer sets an encoding.
const NEUTRAL: Rgb = [0.5, 0.5, 0.5]

export const nodeRadius = (val?: number): number =>
  (val !== undefined) ? normalize(Math.max(val, 0.8), 20, 0) * 5 : DEFAULT_RADIUS

// No per-node charge or per-link distance, so the layout's defaults apply.
export const createDefaultEncoding = (identity: IdentityColour = () => NEUTRAL): SceneEncoding => {

  const scratch = new Color()

  return {
    node: (node: SceneNode): NodeInstruction => ({
      size: node.icon ? ICON_SIZE / 2 : nodeRadius(node.val),
      color: node.color ? toRgb(node.color, scratch) : identity(node.group),
      icon: node.icon,
    }),
    link: (link: SceneLink): LinkInstruction => ({
      color: identity(link.val),
    }),
    activity: (_activity: SceneActivity, context: ActivityContext): ActivityInstruction => ({
      color: context.color,
      radius: context.onNode ? context.size : PARTICLE_RADIUS,
      durationMs: ACTIVITY_DURATION_MS,
    }),
  }
}
