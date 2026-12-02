import { Asset, CompleteView, FoundationSpec, LayerSpec, ViewOverlay, ViewSpec, isComplete, typeLayer } from '../contract'

type Identified = { id: string }

const defined = <T extends object>(value: T): Partial<T> =>
  Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as Partial<T>

const shallow = <T extends object>(base: T | undefined, over: T | undefined): T | undefined =>
  over === undefined ? base : base === undefined ? over : { ...base, ...defined(over) }

/**
 * mergeById
 *
 * @description A higher level's list over a lower one's: ids in `remove` leave first, then each entry patches the
 *              one with its id or is added at the end. So removing and re-adding an id replaces it whole.
 */

export const mergeById = <T extends Identified>(base: ReadonlyArray<T>, over: ReadonlyArray<T> | undefined, patch: (a: T, b: T) => T, remove: ReadonlyArray<string> = []): T[] => {
  const removed = new Set(remove)
  const out = base.filter((entry) => !removed.has(entry.id))
  ;(over ?? []).forEach((entry) => {
    const i = out.findIndex((existing) => existing.id === entry.id)
    if (i >= 0) { out[i] = patch(out[i], entry) } else { out.push(entry) }
  })
  return out
}

const patchFoundation = (a: FoundationSpec, b: FoundationSpec): FoundationSpec =>
  ({ ...a, ...defined(b), ...(a.style || b.style ? { style: shallow(a.style, b.style) } : {}), ...(a.generate || b.generate ? { generate: shallow(a.generate, b.generate) } : {}) })

const patchLayer = (a: LayerSpec, b: LayerSpec): LayerSpec =>
  ({ ...a, ...defined(b), ...(a.style || b.style ? { style: shallow(a.style, b.style) } : {}) })

// Fields set at the higher level win; a space of the same system is patched axis by axis, another system replaces it.
export const patchView = (base: ViewSpec, over: ViewSpec): ViewSpec => {
  const { remove, foundation, layers, space, scale, home, navigation, ...scalars } = over
  const sameSystem = !!space && !!base.space && space.system === base.space.system
  const merged: ViewSpec = {
    ...base,
    ...defined(scalars),
    ...(space ? { space: sameSystem ? { ...base.space, ...defined(space) } as ViewSpec['space'] : space } : {}),
    ...(scale ? { scale: shallow(base.scale, scale) } : {}),
    ...(home ? { home: shallow(base.home, home) } : {}),
    ...(navigation ? { navigation: shallow(base.navigation, navigation) } : {}),
  }
  if (foundation || remove) { merged.foundation = mergeById(base.foundation ?? [], foundation, patchFoundation, remove) }
  if (layers || remove) { merged.layers = mergeById(base.layers ?? [], layers, patchLayer, remove) }
  delete merged.remove
  return merged
}

export const applyOverlay = (views: ReadonlyArray<ViewSpec>, overlay: ViewOverlay | undefined): ViewSpec[] => {
  if (!overlay) { return [...views] }
  const out = mergeById(views, overlay.views, patchView, overlay.remove)
  const first = out.findIndex((view) => view.id === overlay.default)
  return first > 0 ? [out[first], ...out.slice(0, first), ...out.slice(first + 1)] : out
}

// The operator's overlays apply over the source's views: every context's first, then this context's own.
export const layerViews = (source: ReadonlyArray<ViewSpec> | undefined, overlays: ReadonlyArray<ViewOverlay | undefined>): ViewSpec[] =>
  overlays.reduce<ViewSpec[]>((views, overlay) => applyOverlay(views, overlay), (source ?? []).map((view) => patchView({ id: view.id }, view)))

export interface ViewContext {
  // The node properties the context declares to viewers, after the field policy.
  properties: ReadonlySet<string>
  types: ReadonlySet<string>
  relations: ReadonlySet<string>
  assets: ReadonlyMap<string, Asset>
}

const typesOf = (layer: LayerSpec): string[] => layer.select?.type === undefined ? [] : Array.isArray(layer.select.type) ? layer.select.type : [layer.select.type]

/**
 * checkView
 *
 * @description What keeps a merged view from being shown: missing a label or space, an axis, selection or filter on a
 *              property the context does not declare to viewers (so a view cannot depend on withheld attrs), an
 *              unknown type or relation, an asset not in the catalogue or of another primitive, or a sub-layer of
 *              no layer. Empty when the view can be shown.
 */

export const checkView = (view: ViewSpec, context: ViewContext): string[] => {
  const problems: string[] = []
  const property = (key: string, where: string): void => { if (!context.properties.has(key)) { problems.push(`${where} names property ${key}, which the context does not declare`) } }
  if (!isComplete(view)) { problems.push('it has no label or no space') }
  const space = view.space
  if (space?.system === 'spherical') { [space.lat, space.lon, space.radius].forEach((axis) => axis?.property !== undefined && property(axis.property, 'an axis')) }
  if (space?.system === 'cartesian') { [space.x, space.y, space.z].forEach((axis) => axis?.property !== undefined && property(axis.property, 'an axis')) }
  ;(view.foundation ?? []).forEach((entry) => {
    if ((entry.primitive === 'lines' || entry.primitive === 'areas' || entry.primitive === 'labels') && !entry.asset) { problems.push(`foundation ${entry.id} names no asset`) }
    if (!entry.asset) { return }
    const asset = context.assets.get(entry.asset)
    if (!asset) { problems.push(`foundation ${entry.id} names asset ${entry.asset}, which is not in the catalogue`) } else if (asset.primitive !== entry.primitive) { problems.push(`foundation ${entry.id} draws ${entry.primitive} from a ${asset.primitive} asset`) }
  })
  const layerIds = new Set((view.layers ?? []).map((layer) => layer.id))
  ;(view.layers ?? []).forEach((layer) => {
    const known = layer.of === 'links' ? context.relations : context.types
    typesOf(layer).forEach((type) => { if (!known.has(type)) { problems.push(`layer ${layer.id} selects ${layer.of === 'links' ? 'relation' : 'type'} ${type}, which the context does not declare`) } })
    Object.keys(layer.select?.where ?? {}).forEach((key) => property(key, `layer ${layer.id}`))
    if (layer.filter) { property(layer.filter.property, `layer ${layer.id}'s filter`) }
    if (layer.parent && !layerIds.has(layer.parent) && ![...context.types].some((type) => typeLayer(type) === layer.parent)) { problems.push(`layer ${layer.id} is under ${layer.parent}, which is no layer`) }
  })
  return problems
}

// The views a context serves: merged, checked, and the ones with problems left out and reported.
export const effectiveViews = (source: ReadonlyArray<ViewSpec> | undefined, overlays: ReadonlyArray<ViewOverlay | undefined>, context: ViewContext, report: (view: string, problems: string[]) => void = () => {}): CompleteView[] =>
  layerViews(source, overlays).flatMap((view) => {
    const problems = checkView(view, context)
    if (problems.length) { report(view.id, problems); return [] }
    return isComplete(view) ? [view] : []
  })
