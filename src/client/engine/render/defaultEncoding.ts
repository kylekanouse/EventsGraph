import { Color } from 'three'
import { normalize } from '../../../server/lib/Utils'
import {
  ActivityContext, ActivityInstruction, LinkInstruction, NodeInstruction, Rgb, SceneActivity, SceneEncoding, SceneLink,
  SceneNode,
} from '../scene/SceneRenderer'

// d3's schemePaired, the palette three-forcegraph auto-colours with.
const PAIRED: string[] = 'a6cee31f78b4b2df8a33a02cfb9a99e31a1cfdbf6fff7f00cab2d66a3d9affff99b15928'
  .match(/.{6}/g)!.map((hex: string) => '#' + hex)

export const ICON_SIZE: number = 12

export const ACTIVITY_SOUND_URL: string = './assets/audio/bee_buzz.ogg'

// The legacy particle moves 0.01 of its link per frame: 100 frames at 60 frames per second.
export const ACTIVITY_DURATION_MS: number = 1600

const DEFAULT_RADIUS: number = 10,
      PARTICLE_RADIUS: number = 2

const toRgb = (style: string, color: Color = new Color()): Rgb => {
  color.setStyle(style)
  return [color.r, color.g, color.b]
}

// Matches the legacy renderer: one ordinal scale per scene, shared by node groups and link values, in order of first use.
export class OrdinalPalette {

  private _assigned: Map<unknown, string> = new Map()

  colorOf(value: unknown): string {
    let color = this._assigned.get(value)
    if (!color) {
      color = PAIRED[this._assigned.size % PAIRED.length]
      this._assigned.set(value, color)
    }
    return color
  }
}

export const nodeRadius = (val?: number): number =>
  (val !== undefined) ? normalize(Math.max(val, 0.8), 20, 0) * 5 : DEFAULT_RADIUS

const activityColors: Map<string, string> = new Map([['user', 'green'], ['service', 'red']])

export const activityColor = (kind: string | undefined, fallback: Rgb): Rgb => {
  const style = kind ? activityColors.get(kind) : undefined
  return style ? toRgb(style) : fallback
}

// Reproduces the legacy renderer's look: no per-node charge or per-link distance, so the layout's defaults apply.
export const createDefaultEncoding = (palette: OrdinalPalette = new OrdinalPalette()): SceneEncoding => {

  const scratch = new Color()

  return {
    node: (node: SceneNode): NodeInstruction => ({
      size: node.icon ? ICON_SIZE / 2 : nodeRadius(node.val),
      color: toRgb(node.color || palette.colorOf(node.group), scratch),
      icon: node.icon,
    }),
    link: (link: SceneLink): LinkInstruction => ({
      color: toRgb(palette.colorOf(link.val), scratch),
    }),
    activity: (_activity: SceneActivity, context: ActivityContext): ActivityInstruction => ({
      color: activityColor(context.kind, context.color),
      radius: context.onNode ? context.size : PARTICLE_RADIUS,
      durationMs: ACTIVITY_DURATION_MS,
      sound: { url: ACTIVITY_SOUND_URL },
    }),
  }
}
