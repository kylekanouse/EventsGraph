import type { LayerPatch } from '../../viewmodel/Layers'

// The view specification, held by the client until the contract carries it.

export interface AxisSpec {
  property: string
  scale?: 'linear' | 'log' | 'time' | 'ordinal'
  // ordinal: the values in order; a value not listed is unplaced on this axis.
  order?: string[]
  domain?: [number, number]
  range?: [number, number]
  // pin holds the axis at the value; pull draws it there with a positioning force.
  constraint?: 'pin' | 'pull'
  label?: string
  unit?: string
}

export type SpaceSpec =
  | { system: 'cartesian', x?: AxisSpec, y?: AxisSpec, z?: AxisSpec }
  // lat and lon in degrees. radius maps onto a fraction of the sphere's radius, 1 at the surface.
  | { system: 'spherical', lat: AxisSpec, lon: AxisSpec, radius?: AxisSpec, projection?: 'globe' | 'table', centreLon?: number }

// How large the space's extent is in a headset, and how high its surface (a table) or centre (a globe) sits.
export interface Scale {
  metres: number
  height?: number
}

export interface Pose {
  position: [number, number, number]
  target: [number, number, number]
}

export type DesktopNavigation = 'orbit' | 'fly'

export type HeadsetNavigation = 'grab' | 'teleport' | 'fly'

export interface FoundationStyle {
  color?: string
  opacity?: number
}

// Reference geometry in the space's coordinates. Generated primitives take `generate`; catalogue primitives name an
// asset by catalogue id.
export interface FoundationSpec {
  id: string
  label?: string
  hint?: string
  primitive: 'axis' | 'grid' | 'shells' | 'bands' | 'surface' | 'lines' | 'labels'
  asset?: string
  // step: grid spacing (degrees on a sphere). values: where shells, bands or ticks go, in the axis's own units.
  // axis: which axis bands and an axis line follow. labels: text for each value.
  generate?: { step?: number, values?: Array<number | string>, axis?: 'x' | 'y' | 'z' | 'radius', labels?: string[] }
  style?: FoundationStyle
  visible?: boolean
  distance?: [number, number]
}

export interface ViewSpec {
  id: string
  label: string
  space: SpaceSpec
  scale?: Scale
  home?: { desktop?: Pose }
  // What happens to nodes the space cannot place: left to the layout, or drawn to a shell around the space.
  unplaced?: 'free' | 'shell'
  foundation?: FoundationSpec[]
  layers?: LayerPatch[]
  // Names for the values of a property, shown in the legend in place of the raw value.
  valueLabels?: Record<string, Record<string, string>>
  navigation?: { desktop?: DesktopNavigation, headset?: HeadsetNavigation }
}
