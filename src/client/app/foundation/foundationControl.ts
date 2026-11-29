import type { SceneRenderer } from '../../engine/scene/SceneRenderer'
import { ViewSpec } from '../space/view'
import { CATALOGUE, creditLine } from './catalogue'
import { generate } from './generate'

export interface FoundationControl {
  setView(view: ViewSpec | undefined): Promise<void>
}

export type LoadAsset = (url: string) => Promise<unknown>

export const fetchAsset: LoadAsset = async (url) => {
  const res = await fetch(url)
  if (!res.ok) { throw new Error(`${url} answered ${res.status}`) }
  return res.json()
}

/**
 * foundationControl
 *
 * @description Draws the current view's foundation as reference geometry, loading catalogue assets once each, and
 *              reports the credits of the catalogue assets on show. A view changed while assets load wins.
 */

export const foundationControl = (renderer: Pick<SceneRenderer, 'setReference'>, onCredits: (credits: string[]) => void, load: LoadAsset = fetchAsset): FoundationControl => {

  const cache = new Map<string, Promise<unknown>>()
  let generation = 0

  const asset = (id: string): Promise<unknown> => {
    const entry = CATALOGUE[id]
    if (!entry) { return Promise.reject(new Error(`no catalogue asset ${id}`)) }
    let loading = cache.get(id)
    if (!loading) {
      loading = load(entry.url)
      loading.catch(() => cache.delete(id))
      cache.set(id, loading)
    }
    return loading
  }

  return {
    setView: async (view: ViewSpec | undefined): Promise<void> => {
      const mine = ++generation
      const specs = (view?.foundation ?? []).filter((spec) => spec.visible !== false)
      const loaded = await Promise.all(specs.map(async (spec) => {
        if (!spec.asset) { return { spec, ok: true, data: undefined } }
        try { return { spec, ok: true, data: await asset(spec.asset) } } catch (err) {
          console.warn('EventsGraph | foundation asset not loaded', spec.asset, err)
          return { spec, ok: false, data: undefined }
        }
      }))
      if (mine !== generation) { return }
      const shown = loaded.filter((entry) => entry.ok)
      renderer.setReference(view ? shown.flatMap(({ spec, data }) => generate(spec, view.space, data)) : [])
      onCredits([...new Set(shown.flatMap(({ spec }) => spec.asset && CATALOGUE[spec.asset] ? [creditLine(CATALOGUE[spec.asset])] : []))])
    },
  }
}
