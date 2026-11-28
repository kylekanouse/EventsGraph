import { Color } from 'three'
import { normalize } from '../../../server/lib/Utils'
import { SceneLink, SceneNode } from '../scene/SceneRenderer'
import { Encoder, LinkEncoding, NodeEncoding } from '../scene/SceneStore'

// d3's schemePaired, the palette three-forcegraph auto-colours with.
const PAIRED: string[] = 'a6cee31f78b4b2df8a33a02cfb9a99e31a1cfdbf6fff7f00cab2d66a3d9affff99b15928'
  .match(/.{6}/g)!.map((hex: string) => '#' + hex)

export const ICON_SIZE: number = 12

const DEFAULT_RADIUS: number = 10

const toRgb = (style: string, color: Color = new Color()): [number, number, number] => {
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

export const createDefaultEncoder = (palette: OrdinalPalette = new OrdinalPalette()): Encoder => {

  const scratch = new Color()

  return {
    node: (node: SceneNode): NodeEncoding => ({
      size: node.icon ? ICON_SIZE / 2 : nodeRadius(node.val),
      color: toRgb(node.color || palette.colorOf(node.group), scratch),
      icon: node.icon,
    }),
    link: (link: SceneLink): LinkEncoding => ({
      color: toRgb(palette.colorOf(link.val), scratch),
    }),
  }
}

const activityColors: Map<string, string> = new Map([['user', 'green'], ['service', 'red']])

export const activityColor = (sourceKind: string | undefined, linkColor: [number, number, number]): [number, number, number] => {
  const style = sourceKind ? activityColors.get(sourceKind) : undefined
  return style ? toRgb(style) : linkColor
}
