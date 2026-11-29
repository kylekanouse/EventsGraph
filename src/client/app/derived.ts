import type { ReferenceItem } from '../engine/scene/SceneRenderer'
import type { LayerSpec } from '../viewmodel/Layers'
import { matches } from '../viewmodel/Layers'
import { rgb } from './foundation/generate'
import { place } from './space/systems'
import { SpaceSpec } from '../../contract'

interface Entity {
  kind?: string
  attrs?: Record<string, unknown>
}

const DEFAULT_OPACITY: number = 0.45

// From the surface straight down to where the node sits; only where depth is a radius below a surface.
const dropLine = (space: SpaceSpec, node: Entity): number[] => {
  if (space.system !== 'spherical' || !space.radius) { return [] }
  const at = place(space, node.attrs)?.constrain
  const top = place(space, { ...node.attrs, [space.radius.property]: undefined })?.constrain
  if (!at || !top || at.x === undefined || at.y === undefined || at.z === undefined || top.x === undefined || top.y === undefined || top.z === undefined) { return [] }
  return [top.x, top.y, top.z, at.x, at.y, at.z]
}

/**
 * derivedGeometry
 *
 * @description Reference geometry derived from the data: for each derived layer on show, one line set over the nodes
 *              it selects that are drawn.
 */

export const derivedGeometry = (space: SpaceSpec | undefined, layers: Array<LayerSpec & { opacity: number }>, nodes: Iterable<Entity>, drawn: (node: Entity) => boolean): ReferenceItem[] => {
  if (!space || !layers.length) { return [] }
  const all = [...nodes]
  return layers.flatMap((layer): ReferenceItem[] => {
    if (layer.derive !== 'dropLine') { return [] }
    const segments = all.filter((node) => matches(layer.select, node) && drawn(node)).flatMap((node) => dropLine(space, node))
    if (!segments.length) { return [] }
    return [{
      id: layer.id, kind: 'lines', segments: new Float32Array(segments), color: rgb(layer.style?.color),
      opacity: (layer.style?.opacity ?? DEFAULT_OPACITY) * layer.opacity,
      ...(space.system === 'spherical' && space.projection !== 'table' ? { facing: [0, 0, 0] as [number, number, number] } : {}),
    }]
  })
}
