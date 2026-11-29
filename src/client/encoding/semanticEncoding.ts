import { Rgb, SceneEncoding } from '../engine/scene/SceneRenderer'
import Semantics, { HEALTH_LOOK } from '../viewmodel/Semantics'

const hex = (color: string): Rgb => {
  const n = parseInt(color.slice(1), 16)
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]
}

const EMPHASIS = { critical: 2, warning: 1 } as const

const INACTIVE_DIM = 0.35

/**
 * semanticEncoding
 *
 * @description Decorates any encoding with resolved meaning: a health ring and label emphasis on nodes, a dimmed
 *              fill for inactive ones, and a diamond for activities whose outcome is an error. The engine only sees
 *              channels; what they mean stays here.
 */

export const semanticEncoding = (base: SceneEncoding, semantics: Semantics): SceneEncoding => ({
  node: (node) => {
    const out = base.node(node)
    const health = semantics.healthOf(node)
    if (!health) { return out }
    const look = HEALTH_LOOK[health]
    return {
      ...out,
      ...(look.color && look.ring ? { outline: { color: hex(look.color), style: look.ring } } : {}),
      ...(health === 'critical' || health === 'warning' ? { emphasis: Math.max(out.emphasis ?? 0, EMPHASIS[health]) } : {}),
      ...(health === 'inactive' ? { color: out.color.map((c) => c * INACTIVE_DIM) as Rgb } : {}),
    }
  },
  link: (link) => base.link(link),
  activity: (activity, context) => {
    const out = base.activity(activity, context)
    return semantics.outcomeOf({ kind: activity.kind ?? '', outcome: activity.outcome }) === 'error' ? { ...out, shape: 'diamond' } : out
  },
})
