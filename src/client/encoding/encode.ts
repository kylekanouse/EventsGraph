import { Color } from 'three'
import { EncodingProfile, ValueMapping } from '../../contract'
import {
  ActivityContext, ActivityInstruction, LinkInstruction, NodeInstruction, Rgb, SceneActivity, SceneEncoding, SceneLink,
  SceneNode,
} from '../engine/scene/SceneRenderer'
import { createDefaultEncoding } from '../engine/render/defaultEncoding'

type Entity = { kind?: string, group?: unknown, val?: number, magnitude?: number, label?: string, attrs?: Record<string, unknown> }

type NumberChannel = number | ValueMapping | undefined

type ColorChannel = string | { from: string, map: Record<string, string>, default?: string } | undefined

// Particle speed is a fraction of the link per frame at 60 frames per second.
const FRAME_MS: number = 1000 / 60

const field = (entity: Entity, path: string): unknown =>
  path.startsWith('attrs.') ? entity.attrs?.[path.slice(6)] : (entity as Record<string, unknown>)[path]

const matches = (match: Record<string, unknown> | undefined, entity: Entity): boolean =>
  !match || Object.entries(match).every(([path, value]) => field(entity, path) === value)

const scaled = (value: number, scale: ValueMapping['scale']): number => {
  if (scale === 'sqrt') { return Math.sqrt(Math.max(0, value)) }
  if (scale === 'log') { return Math.log10(Math.max(1e-9, value)) }
  return value
}

// Values outside the domain clamp to the ends of the range. The domain defaults to [0, 1].
export const mapValue = (mapping: ValueMapping, entity: Entity): number | undefined => {

  const raw = field(entity, mapping.from)
  const value = (typeof raw === 'number') ? raw : (typeof raw === 'string' && raw.trim() !== '') ? Number(raw) : NaN
  if (!Number.isFinite(value)) { return undefined }

  const [d0, d1] = mapping.domain || [0, 1],
        [r0, r1] = mapping.range,
        lo = scaled(d0, mapping.scale),
        hi = scaled(d1, mapping.scale),
        t = (hi === lo) ? 1 : Math.min(1, Math.max(0, (scaled(value, mapping.scale) - lo) / (hi - lo)))

  return r0 + (r1 - r0) * t
}

const numberOf = (channel: NumberChannel, entity: Entity): number | undefined =>
  (channel === undefined) ? undefined : (typeof channel === 'number') ? channel : mapValue(channel, entity)

const scratch = new Color()

// Three.js leaves the colour unchanged (and warns) for a style it does not know, so a sentinel shows the miss.
const rgb = (style: string): Rgb | undefined => {
  scratch.setRGB(-1, -1, -1)
  scratch.setStyle(style)
  return (scratch.r < 0) ? undefined : [scratch.r, scratch.g, scratch.b]
}

const colorOf = (channel: ColorChannel, entity: Entity): Rgb | undefined => {
  if (channel === undefined) { return undefined }
  if (typeof channel === 'string') { return rgb(channel) }
  const value = field(entity, channel.from)
  const style = (value === undefined) ? channel.default : (channel.map[String(value)] ?? channel.default)
  return style ? rgb(style) : undefined
}

/**
 * createProfileEncoding
 *
 * @description A SceneEncoding from an encoding profile. Rules apply in order and later rules override earlier
 *              ones per channel; a channel no rule sets keeps the fallback's value.
 */

export const createProfileEncoding = (profile: EncodingProfile, fallback: SceneEncoding = createDefaultEncoding()): SceneEncoding => ({

  node: (node: SceneNode): NodeInstruction => {
    const out: NodeInstruction = { ...fallback.node(node) }
    ;(profile.nodes || []).forEach((rule) => {
      if (!matches(rule.match, node)) { return }
      const size = numberOf(rule.size, node)
      if (size !== undefined) { out.size = size }
      const color = colorOf(rule.color, node)
      if (color) { out.color = color }
      const charge = numberOf(rule.charge, node)
      if (charge !== undefined) { out.charge = charge }
      const emphasis = numberOf(rule.emphasis, node)
      if (emphasis !== undefined) { out.emphasis = emphasis }
      if (rule.icon) { out.icon = rule.icon }
    })
    return out
  },

  // A link's width has nowhere to go yet: the engine draws links as 1-pixel lines.
  link: (link: SceneLink): LinkInstruction => {
    const out: LinkInstruction = { ...fallback.link(link) }
    ;(profile.links || []).forEach((rule) => {
      if (!matches(rule.match, link)) { return }
      const color = colorOf(rule.color, link)
      if (color) { out.color = color }
      const distance = numberOf(rule.distance, link)
      if (distance !== undefined) { out.distance = distance }
    })
    return out
  },

  // A particle rule shapes activities on links and a pulse rule activities on nodes; a sound rule applies to both.
  activity: (activity: SceneActivity, context: ActivityContext): ActivityInstruction => {
    const out: ActivityInstruction = { ...fallback.activity(activity, context) }
    ;(profile.activities || []).forEach((rule) => {
      if (!matches(rule.match, activity)) { return }
      if (!context.onNode && rule.particle) {
        const color = rule.particle.color ? rgb(rule.particle.color) : undefined
        if (color) { out.color = color }
        if (rule.particle.width) { out.radius = rule.particle.width / 2 }
        const speed = numberOf(rule.particle.speed, activity)
        if (speed !== undefined && speed > 0) { out.durationMs = FRAME_MS / speed }
      }
      if (context.onNode && rule.pulse) {
        const color = rule.pulse.color ? rgb(rule.pulse.color) : undefined
        if (color) { out.color = color }
        if (rule.pulse.scale) { out.radius = context.size * rule.pulse.scale }
        if (rule.pulse.decayMs) { out.durationMs = rule.pulse.decayMs }
      }
      if (rule.sound) {
        out.sound = { url: rule.sound.url, volume: numberOf(rule.sound.volume, activity) }
      }
    })
    if (activity.durationMs !== undefined) { out.durationMs = activity.durationMs }
    return out
  },
})
