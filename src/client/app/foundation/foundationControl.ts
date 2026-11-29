import type { ReferenceItem, SceneRenderer } from '../../engine/scene/SceneRenderer'
import type { FoundationLayer } from '../../viewmodel/Layers'
import { Asset, CompleteView as ViewSpec, creditLine } from '../../../contract'
import { generate } from './generate'

export interface FoundationLook {
  visible(id: string): boolean
  // A factor on the opacity the view designed.
  opacity(id: string): number
}

export interface FoundationControl {
  setView(view: ViewSpec | undefined): Promise<void>
  setLook(look: FoundationLook): Promise<void>
}

export type LoadAsset = (url: string) => Promise<unknown>

export const fetchAsset: LoadAsset = async (url) => {
  const res = await fetch(url)
  if (!res.ok) { throw new Error(`${url} answered ${res.status}`) }
  return res.json()
}

export type Catalogue = ReadonlyMap<string, Asset>

export const foundationLayers = (view: ViewSpec | undefined, catalogue: Catalogue): FoundationLayer[] => (view?.foundation ?? []).map((spec) => ({
  id: spec.id,
  label: spec.label ?? spec.id,
  ...(spec.visible === false ? { visible: false } : {}),
  ...(spec.hint ? { hint: spec.hint } : {}),
  ...(spec.asset && catalogue.get(spec.asset) ? { credit: creditLine(catalogue.get(spec.asset) as Asset) } : {}),
}))

const DEFAULT_LOOK = (view: ViewSpec | undefined): FoundationLook => ({
  visible: (id) => view?.foundation?.find((spec) => spec.id === id)?.visible !== false,
  opacity: () => 1,
})

const restyle = (item: ReferenceItem, factor: number): ReferenceItem => item.kind === 'labels' ? item : { ...item, opacity: item.opacity * factor }

/**
 * foundationControl
 *
 * @description Draws the current view's foundation as reference geometry: the entries the viewer shows, at the
 *              opacity they chose. Catalogue assets load once each, when first shown; geometry is generated once per
 *              view, so a change of look only restyles it. A view changed while assets load wins. Reports which
 *              entries it drew, so only their credits are owed.
 */

export const foundationControl = (renderer: Pick<SceneRenderer, 'setReference'>, catalogue: () => Catalogue, onDrawn: (ids: string[]) => void, load: LoadAsset = fetchAsset): FoundationControl => {

  const cache = new Map<string, Promise<unknown>>()
  const generated = new Map<string, ReferenceItem[]>()
  let view: ViewSpec | undefined
  let look: FoundationLook = DEFAULT_LOOK(undefined)
  let generation = 0

  const asset = (id: string): Promise<unknown> => {
    const entry = catalogue().get(id)
    if (!entry) { return Promise.reject(new Error(`no catalogue asset ${id}`)) }
    let loading = cache.get(id)
    if (!loading && entry.primitive === 'image') { loading = Promise.resolve(`./${entry.file}`) }
    if (!loading) {
      loading = load(`./${entry.file}`)
      loading.catch(() => cache.delete(id))
      cache.set(id, loading)
    }
    return loading
  }

  const draw = async (): Promise<void> => {
    const mine = ++generation, current = view
    const specs = (current?.foundation ?? []).filter((spec) => look.visible(spec.id))
    await Promise.all(specs.filter((spec) => !generated.has(spec.id)).map(async (spec) => {
      let data: unknown
      if (spec.asset) {
        try { data = await asset(spec.asset) } catch (err) {
          console.warn('EventsGraph | foundation asset not loaded', spec.asset, err)
          return
        }
      }
      if (current && view === current) { generated.set(spec.id, generate(spec, current.space, data)) }
    }))
    if (mine !== generation) { return }
    const drawn = specs.filter((spec) => generated.has(spec.id))
    renderer.setReference(drawn.flatMap((spec) => (generated.get(spec.id) ?? []).map((item) => restyle(item, look.opacity(spec.id)))), 'foundation')
    onDrawn(drawn.map((spec) => spec.id))
  }

  return {
    setView: (next: ViewSpec | undefined): Promise<void> => {
      if (next !== view) { generated.clear() }
      view = next
      look = DEFAULT_LOOK(next)
      return draw()
    },
    setLook: (next: FoundationLook): Promise<void> => {
      look = next
      return draw()
    },
  }
}
