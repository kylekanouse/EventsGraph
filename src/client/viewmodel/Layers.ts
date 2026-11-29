import type { Swatch } from './legend'
import { Store, createStore } from './store'

export type Scalar = string | number | boolean

// Keyed on kinds until the contract carries ontology types.
export interface Match {
  kind?: string | string[]
  where?: Record<string, Scalar>
}

// Hides what falls below a minimum the viewer sets; at the domain's lower end it hides nothing.
export interface RangeFilter {
  property: string
  label: string
  domain: [number, number]
  step?: number
}

export interface LayerStyle {
  color?: string
  opacity?: number
}

export interface LayerSpec {
  id: string
  label: string
  band?: 'data' | 'derived'
  of?: 'nodes' | 'links'
  select: Match
  // A sub-layer is listed under its parent and narrows it.
  parent?: string
  hint?: string
  filter?: RangeFilter
  derive?: 'dropLine'
  style?: LayerStyle
  visible?: boolean
  opacity?: number
  attribution?: string[]
}

// A view's layer: a new one needs a label and a selection; one patching an automatic layer may leave them out.
export type LayerPatch = Omit<LayerSpec, 'label' | 'select'> & Partial<Pick<LayerSpec, 'label' | 'select'>>

export interface FoundationLayer {
  id: string
  label: string
  visible?: boolean
  opacity?: number
  credit?: string
  hint?: string
}

export interface LayerState {
  visible: Record<string, boolean>
  opacity: Record<string, number>
  min: Record<string, number>
  solo?: string
}

export interface KindDeclaration {
  kind: string
  label: string
  hidden?: boolean
}

export interface LayerSetup {
  nodeKinds: KindDeclaration[]
  linkKinds: KindDeclaration[]
  layers?: LayerPatch[]
  foundation?: FoundationLayer[]
}

export interface LayersState {
  specs: LayerSpec[]
  foundation: FoundationLayer[]
  state: LayerState
}

export interface LayerRow {
  id: string
  label: string
  band: 'data' | 'derived' | 'foundation'
  depth: 0 | 1
  visible: boolean
  // Visible, under a visible parent, and inside the solo if there is one.
  shown: boolean
  soloable: boolean
  soloed: boolean
  links?: boolean
  count?: number
  swatch?: Swatch
  hint?: string
  opacity?: number
  filter?: RangeFilter & { value: number }
  attribution?: string[]
}

interface Entity {
  kind?: string
  attrs?: Record<string, unknown>
}

export interface RowInputs {
  nodes: Iterable<Entity>
  links: Iterable<{ kind?: string }>
  kindLabel(kind: string): string
  swatch?(node: Entity): Swatch | undefined
}

export const OVERLAY_LAYER: string = 'overlay'

export const kindLayer = (kind: string | undefined): string => `kind:${kind ?? ''}`

export const relationLayer = (kind: string | undefined): string => `relation:${kind ?? ''}`

const EMPTY_STATE: LayerState = { visible: {}, opacity: {}, min: {} }

const kinds = (match: Match): string[] | undefined => match.kind === undefined ? undefined : Array.isArray(match.kind) ? match.kind : [match.kind]

export const matches = (match: Match, entity: Entity): boolean => {
  const wanted = kinds(match)
  if (wanted && !wanted.includes(entity.kind ?? '')) { return false }
  return Object.entries(match.where ?? {}).every(([key, value]) => entity.attrs?.[key] === value)
}

const merged = (automatic: LayerSpec[], declared: LayerPatch[]): LayerSpec[] => {
  const byId = new Map(automatic.map((spec) => [spec.id, spec]))
  declared.forEach((patch) => {
    const base = byId.get(patch.id)
    if (base) { byId.set(patch.id, { ...base, ...patch, label: patch.label ?? base.label, select: patch.select ?? base.select }); return }
    if (patch.label && patch.select) { byId.set(patch.id, { ...patch, label: patch.label, select: patch.select }) }
  })
  return [...byId.values()]
}

/**
 * Layers
 *
 * @description What the viewer sees of the world, as layers: one per node kind and relation kind, one for the
 *              viewer's own overlay, and those a view declares (sub-layers, filters, derived geometry). Holds the
 *              viewer's state for each (visible, opacity, minimum, solo) and decides from it which nodes and links
 *              are drawn. A view's layer with an automatic layer's id patches it.
 */

export default class Layers {

  readonly store: Store<LayersState> = createStore<LayersState>({ specs: [], foundation: [], state: EMPTY_STATE })

  get state(): LayersState { return this.store.get() }

  subscribe(listener: (state: LayersState) => void): () => void { return this.store.subscribe(listener) }

  // Keeps the viewer's state unless one is given, so switching views keeps layers that share an id.
  configure(setup: LayerSetup, state?: LayerState): void {
    const automatic: LayerSpec[] = [
      ...setup.nodeKinds.map((k): LayerSpec => ({ id: kindLayer(k.kind), label: k.label, select: { kind: k.kind }, ...(k.hidden ? { visible: false } : {}) })),
      ...setup.linkKinds.map((k): LayerSpec => ({ id: relationLayer(k.kind), label: k.label, of: 'links', select: { kind: k.kind } })),
      { id: OVERLAY_LAYER, label: 'Your results', hint: 'only you see these', select: { where: { overlay: true } } },
    ]
    this.store.set({ specs: merged(automatic, setup.layers ?? []), foundation: setup.foundation ?? [], state: state ?? this.state.state })
  }

  private _spec(id: string): LayerSpec | undefined { return this.state.specs.find((spec) => spec.id === id) }

  private _change(change: (state: LayerState) => LayerState): void { this.store.set({ ...this.state, state: change(this.state.state) }) }

  private _default(id: string): boolean {
    const foundation = this.state.foundation.find((layer) => layer.id === id)
    return (foundation ? foundation.visible : this._spec(id)?.visible) ?? true
  }

  isVisible(id: string): boolean { return this.state.state.visible[id] ?? this._default(id) }

  opacity(id: string): number {
    const foundation = this.state.foundation.find((layer) => layer.id === id)
    return this.state.state.opacity[id] ?? (foundation ? foundation.opacity : this._spec(id)?.opacity) ?? 1
  }

  minimum(id: string): number | undefined {
    const filter = this._spec(id)?.filter
    return filter ? this.state.state.min[id] ?? filter.domain[0] : undefined
  }

  setVisible(id: string, visible: boolean): void {
    this._change((state) => ({ ...state, visible: { ...state.visible, [id]: visible }, solo: state.solo === id && !visible ? undefined : state.solo }))
  }

  setOpacity(id: string, opacity: number): void {
    this._change((state) => ({ ...state, opacity: { ...state.opacity, [id]: Math.max(0, Math.min(1, opacity)) } }))
  }

  setMinimum(id: string, value: number): void { this._change((state) => ({ ...state, min: { ...state.min, [id]: value } })) }

  // Soloing the soloed layer again ends the solo. Only node layers can be soloed.
  solo(id: string | undefined): void {
    const spec = id === undefined ? undefined : this._spec(id) ?? (id.startsWith('kind:') ? { of: 'nodes' as const, band: 'data' as const } : undefined)
    if (id !== undefined && (!spec || spec.of === 'links' || (spec.band ?? 'data') !== 'data')) { return }
    this._change((state) => ({ ...state, solo: state.solo === id ? undefined : id }))
  }

  reset(): void { this._change(() => EMPTY_STATE) }

  isKindHidden(kind: string | undefined): boolean { return !this.isVisible(kindLayer(kind)) }

  setKindHidden(kind: string | undefined, hidden: boolean): void { this.setVisible(kindLayer(kind), !hidden) }

  // Shows only `kinds` among those present; null shows every kind present.
  showOnlyKinds(only: string[] | null, present: Iterable<string>): void {
    const visible = { ...this.state.state.visible }
    for (const kind of present) { visible[kindLayer(kind)] = !only || only.includes(kind) }
    this._change((state) => ({ ...state, visible, solo: undefined }))
  }

  private _nodeSpecs(): LayerSpec[] { return this.state.specs.filter((spec) => spec.of !== 'links' && (spec.band ?? 'data') === 'data') }

  private _passes(spec: LayerSpec, node: Entity): boolean {
    const min = this.minimum(spec.id)
    if (!spec.filter || min === undefined || min <= spec.filter.domain[0]) { return true }
    const value = node.attrs?.[spec.filter.property]
    return typeof value === 'number' && value >= min
  }

  private _chain(id: string): LayerSpec[] {
    const out: LayerSpec[] = []
    for (let spec = this._spec(id); spec && !out.includes(spec); spec = spec.parent ? this._spec(spec.parent) : undefined) { out.push(spec) }
    return out
  }

  visibleNode(node: Entity): boolean {
    const specs = this._nodeSpecs().filter((spec) => matches(spec.select, node))
    if (!specs.every((spec) => this._passes(spec, node))) { return false }
    const { solo } = this.state.state
    if (solo !== undefined) {
      const chain = this._chain(solo)
      return chain.length ? chain.every((spec) => matches(spec.select, node)) : solo === kindLayer(node.kind)
    }
    return this.isVisible(kindLayer(node.kind)) && specs.every((spec) => this.isVisible(spec.id))
  }

  visibleLink(link: { kind?: string }): boolean { return this.isVisible(relationLayer(link.kind)) }

  derived(): Array<LayerSpec & { opacity: number }> {
    return this.state.specs.filter((spec) => spec.band === 'derived' && this.isVisible(spec.id)).map((spec) => ({ ...spec, opacity: this.opacity(spec.id) }))
  }

  // How many layers are shown or hidden against their defaults, counting a solo and a raised minimum.
  changed(): number {
    const { visible, min, solo } = this.state.state
    const toggled = Object.entries(visible).filter(([id, on]) => on !== this._default(id)).length
    const raised = Object.entries(min).filter(([id, value]) => { const filter = this._spec(id)?.filter; return !!filter && value > filter.domain[0] }).length
    return toggled + raised + (solo !== undefined ? 1 : 0)
  }

  rows(inputs: RowInputs): LayerRow[] {

    const { specs, state } = this.state
    const nodes = [...inputs.nodes], links = [...inputs.links]
    const nodeSpecs = this._nodeSpecs()
    const present = [...new Set(nodes.map((node) => node.kind ?? ''))]
    const kindSpecs: LayerSpec[] = [
      ...nodeSpecs.filter((spec) => spec.id.startsWith('kind:')),
      ...present.filter((kind) => !this._spec(kindLayer(kind))).map((kind): LayerSpec => ({ id: kindLayer(kind), label: inputs.kindLabel(kind), select: { kind } })),
    ]
    const insideSolo = (id: string): boolean => state.solo === undefined || this._chain(state.solo).some((spec) => spec.id === id) || this._chain(id).some((spec) => spec.id === state.solo) || state.solo === id

    const nodeRow = (spec: LayerSpec, depth: 0 | 1): LayerRow => {
      const matching = nodes.filter((node) => matches(spec.select, node))
      const sample = matching[0]
      const parentShown = !spec.parent || this.isVisible(spec.parent)
      const min = this.minimum(spec.id)
      return {
        id: spec.id, label: spec.label, band: 'data', depth,
        visible: this.isVisible(spec.id),
        shown: state.solo !== undefined ? insideSolo(spec.id) : this.isVisible(spec.id) && parentShown,
        soloable: true, soloed: state.solo === spec.id,
        count: matching.length,
        swatch: sample ? inputs.swatch?.(sample) : undefined,
        hint: spec.hint, attribution: spec.attribution,
        ...(spec.filter && min !== undefined ? { filter: { ...spec.filter, value: min } } : {}),
      }
    }

    const rows: LayerRow[] = []
    kindSpecs.forEach((spec) => {
      rows.push(nodeRow(spec, 0))
      nodeSpecs.filter((child) => child.parent === spec.id).forEach((child) => rows.push(nodeRow(child, 1)))
    })
    nodeSpecs.filter((spec) => !spec.id.startsWith('kind:') && spec.id !== OVERLAY_LAYER && (!spec.parent || !kindSpecs.some((k) => k.id === spec.parent))).forEach((spec) => rows.push(nodeRow(spec, 0)))

    specs.filter((spec) => spec.of === 'links').forEach((spec) => {
      const count = links.filter((link) => matches(spec.select, link)).length
      rows.push({ id: spec.id, label: spec.label, band: 'data', depth: 0, visible: this.isVisible(spec.id), shown: this.isVisible(spec.id) && state.solo === undefined, soloable: false, soloed: false, links: true, count, hint: spec.hint })
    })

    const overlay = this._spec(OVERLAY_LAYER)
    if (overlay) {
      const row = nodeRow(overlay, 0)
      if (row.count || !row.visible || row.soloed) { rows.push(row) }
    }

    specs.filter((spec) => spec.band === 'derived').forEach((spec) => {
      rows.push({ id: spec.id, label: spec.label, band: 'derived', depth: 0, visible: this.isVisible(spec.id), shown: this.isVisible(spec.id), soloable: false, soloed: false, hint: spec.hint, opacity: this.opacity(spec.id) })
    })

    this.state.foundation.forEach((layer) => {
      rows.push({ id: layer.id, label: layer.label, band: 'foundation', depth: 0, visible: this.isVisible(layer.id), shown: this.isVisible(layer.id), soloable: false, soloed: false, hint: layer.hint, opacity: this.opacity(layer.id), attribution: layer.credit ? [layer.credit] : undefined })
    })

    return rows
  }
}

// Every credit owed by what is on screen: data layers with something shown, and foundation layers shown.
export const creditsOf = (rows: LayerRow[]): string[] =>
  [...new Set(rows.filter((row) => row.shown && (row.band === 'foundation' || (row.count ?? 0) > 0)).flatMap((row) => row.attribution ?? []))]
