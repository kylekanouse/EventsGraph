import { z } from './zod'
import { COORDINATES } from './semantics'

const Key = z.string().min(1).max(100)

const Label = z.string().min(1).max(200)

const Finite = z.number().finite()

const Range = z.tuple([Finite, Finite])

const Point = z.tuple([Finite, Finite, Finite])

// An asset is named by id only, which cannot be a path or a URL.
const AssetId = z.string().min(1).max(100).regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, 'letters, digits, dot, dash or underscore')

const Scalar = z.union([z.string().max(200), z.number(), z.boolean()])

// Axes and selections name ontology properties: the keys of a node's attrs. An axis may instead name a coordinate,
// which reads whichever property each type declares for it, so one space serves sources that name it differently.
export const AxisSpecSchema = z.object({
  property: Key.optional(),
  coordinate: z.enum(COORDINATES).optional(),
  scale: z.enum(['linear', 'log', 'time', 'ordinal']).optional(),
  // ordinal: the values in order; a value not listed is unplaced on this axis.
  order: z.array(z.string().max(200)).max(200).optional(),
  domain: Range.optional(),
  range: Range.optional(),
  // pin holds the axis at the value; pull draws it there with a positioning force.
  constraint: z.enum(['pin', 'pull']).optional(),
  label: Label.optional(),
  unit: z.string().min(1).max(20).optional(),
}).strict().refine((axis) => (axis.property === undefined) !== (axis.coordinate === undefined), { message: 'an axis names a property or a coordinate' })

// spherical: lat and lon in degrees; radius maps onto a fraction of the sphere's radius, 1 at the surface.
// polar: a horizontal disc; radius in scene units from the centre, angle in degrees, height up. An unmapped angle is
// left to the layout, so nodes spread around their ring.
export const SpaceSpecSchema = z.discriminatedUnion('system', [
  z.object({ system: z.literal('cartesian'), x: AxisSpecSchema.optional(), y: AxisSpecSchema.optional(), z: AxisSpecSchema.optional() }).strict(),
  z.object({
    system: z.literal('spherical'), lat: AxisSpecSchema, lon: AxisSpecSchema, radius: AxisSpecSchema.optional(),
    projection: z.enum(['globe', 'table']).optional(), centreLon: z.number().min(-180).max(180).optional(),
  }).strict(),
  z.object({ system: z.literal('polar'), radius: AxisSpecSchema, angle: AxisSpecSchema.optional(), height: AxisSpecSchema.optional() }).strict(),
])

// How large the space's extent is in a headset, and how high its surface (a table) or centre (a globe) sits.
export const ScaleSchema = z.object({ metres: z.number().positive().max(100), height: z.number().min(0).max(5).optional() }).strict()

export const PoseSchema = z.object({ position: Point, target: Point }).strict()

export const SPACE_AXES = ['x', 'y', 'z', 'radius', 'angle'] as const

export const TICK_FORMATS = ['plain', 'power', 'words'] as const

const SpaceAxis = z.enum(SPACE_AXES)

// Generated from the axis's domain; listed `values` win over them.
export const TicksSpecSchema = z.object({
  step: z.number().positive().finite().optional(),
  decades: z.boolean().optional(),
  minor: z.boolean().optional(),
  format: z.enum(TICK_FORMATS).optional(),
}).strict()

export const FoundationSpecSchema = z.object({
  id: Key,
  label: Label.optional(),
  hint: Label.optional(),
  primitive: z.enum(['axis', 'grid', 'shells', 'bands', 'surface', 'lines', 'areas', 'labels', 'image']),
  asset: AssetId.optional(),
  // step: grid spacing (degrees on a sphere and for spokes). values: where shells, bands, spokes or ticks go, in the
  // axis's own units. axis: which axis bands, an axis line or spokes (angle) follow. labels: text for each value. An
  // image lies flat across the extent at the first value of the y axis, or on its floor. on: which axes an asset's
  // pairs are values of, in a cartesian or polar space. through: an axis or grid at the other axes' value 0, or at
  // their edge. plane: the plane a cartesian grid lies in.
  generate: z.object({
    step: z.number().positive().max(360).optional(),
    values: z.array(z.union([Finite, z.string().max(200)])).max(100).optional(),
    axis: SpaceAxis.optional(),
    labels: z.array(z.string().max(200)).max(100).optional(),
    ticks: TicksSpecSchema.optional(),
    on: z.tuple([SpaceAxis, SpaceAxis]).refine(([a, b]) => a !== b, { message: 'two different axes' }).optional(),
    through: z.enum(['origin', 'edge']).optional(),
    plane: z.enum(['xz', 'xy']).optional(),
  }).strict().optional(),
  style: z.object({ color: z.string().min(1).max(64).optional(), opacity: z.number().min(0).max(1).optional(), dashed: z.boolean().optional() }).strict().optional(),
  visible: z.boolean().optional(),
  distance: Range.optional(),
}).strict()

// Keyed on ontology types (a node's kind) and property values.
export const ViewMatchSchema = z.object({
  type: z.union([Key, z.array(Key).max(50)]).optional(),
  where: z.record(Key, Scalar).optional(),
}).strict()

// Hides what falls below a minimum the viewer sets; at the domain's lower end it hides nothing.
export const RangeFilterSchema = z.object({ property: Key, label: Label, domain: Range, step: z.number().positive().optional() }).strict()

// A new layer needs a label and a selection; one patching an inherited or automatic layer may leave them out.
export const LayerSpecSchema = z.object({
  id: Key,
  label: Label.optional(),
  band: z.enum(['data', 'derived']).optional(),
  of: z.enum(['nodes', 'links']).optional(),
  select: ViewMatchSchema.optional(),
  // A sub-layer is listed under its parent and narrows it.
  parent: Key.optional(),
  hint: Label.optional(),
  filter: RangeFilterSchema.optional(),
  // hull: an outline around each group of the selected nodes, grouped by the `group` property's value.
  derive: z.enum(['dropLine', 'hull']).optional(),
  group: Key.optional(),
  style: z.object({ color: z.string().min(1).max(64).optional(), opacity: z.number().min(0).max(1).optional() }).strict().optional(),
  visible: z.boolean().optional(),
  opacity: z.number().min(0).max(1).optional(),
  attribution: z.array(z.string().min(1).max(300)).max(10).optional(),
}).strict()

// As a source declares a view it is whole; as an overlay patches one, any field may be left out. `remove` drops
// inherited foundation entries and layers by id.
export const ViewSpecSchema = z.object({
  id: Key,
  label: Label.optional(),
  space: SpaceSpecSchema.optional(),
  scale: ScaleSchema.optional(),
  // fit: once the layout first settles, the camera frames what is visible, and Home returns there; a space that pins every
  // axis to a range is framed by its extent at once.
  home: z.object({ desktop: z.union([PoseSchema, z.literal('fit')]).optional() }).strict().optional(),
  // What happens to nodes the space cannot place: left to the layout, or drawn to a shell around the space.
  unplaced: z.enum(['free', 'shell']).optional(),
  foundation: z.array(FoundationSpecSchema).max(50).optional(),
  layers: z.array(LayerSpecSchema).max(100).optional(),
  navigation: z.object({ desktop: z.enum(['orbit', 'fly']).optional(), headset: z.enum(['grab', 'teleport', 'fly']).optional() }).strict().optional(),
  remove: z.array(Key).max(100).optional(),
}).strict()

// The operator's changes to a context's views, or to every context's: patch or add views by id, drop views, and
// choose which opens first.
export const ViewOverlaySchema = z.object({
  views: z.array(ViewSpecSchema).max(50).optional(),
  remove: z.array(Key).max(50).optional(),
  default: Key.optional(),
}).strict()

// A path under the site's assets directory: relative, no scheme, no segment starting with a dot.
export const AssetFileSchema = z.string().max(300).regex(/^assets\/(?:[A-Za-z0-9_-][A-Za-z0-9._-]*\/)*[A-Za-z0-9_-][A-Za-z0-9._-]*$/, 'a path under assets/ without dot segments')

export const AssetSchema = z.object({
  id: AssetId,
  primitive: z.enum(['lines', 'areas', 'labels', 'image']),
  file: AssetFileSchema,
  credit: z.string().min(1).max(300),
  licence: z.string().min(1).max(100),
}).strict().refine((asset) => asset.primitive !== 'image' || /\.(png|jpe?g|webp|svg)$/i.test(asset.file), { message: 'an image asset is a png, jpeg, webp or svg file', path: ['file'] })

export type AxisSpec = z.infer<typeof AxisSpecSchema>
export type SpaceSpec = z.infer<typeof SpaceSpecSchema>
export type Scale = z.infer<typeof ScaleSchema>
export type Pose = z.infer<typeof PoseSchema>
export type FoundationSpec = z.infer<typeof FoundationSpecSchema>
export type FoundationStyle = NonNullable<FoundationSpec['style']>
export type TicksSpec = z.infer<typeof TicksSpecSchema>
export type SpaceAxis = typeof SPACE_AXES[number]
export type TickFormat = typeof TICK_FORMATS[number]
export type ViewMatch = z.infer<typeof ViewMatchSchema>
export type RangeFilter = z.infer<typeof RangeFilterSchema>
export type LayerSpec = z.infer<typeof LayerSpecSchema>
export type ViewSpec = z.infer<typeof ViewSpecSchema>
export type ViewOverlay = z.infer<typeof ViewOverlaySchema>
export type Asset = z.infer<typeof AssetSchema>
export type DesktopNavigation = NonNullable<NonNullable<ViewSpec['navigation']>['desktop']>
export type HeadsetNavigation = NonNullable<NonNullable<ViewSpec['navigation']>['headset']>

// A view with what it needs to be shown: a label and a space.
export type CompleteView = ViewSpec & { label: string, space: SpaceSpec }

export const isComplete = (view: ViewSpec): view is CompleteView => !!view.label && !!view.space

// The viewer's automatic layers, one per type and relation type and one for the viewer's own overlay; a view names
// them by these ids to patch them.
export const typeLayer = (type: string | undefined): string => `type:${type ?? ''}`

export const relationLayer = (type: string | undefined): string => `relation:${type ?? ''}`

export const OVERLAY_LAYER: string = 'overlay'

export const creditLine = (asset: Pick<Asset, 'credit' | 'licence'>): string => `${asset.credit} (${asset.licence})`
