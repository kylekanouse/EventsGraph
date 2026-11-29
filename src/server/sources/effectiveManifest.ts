import { Asset, FieldRef, Manifest, ManifestContext, ViewOverlay, fieldKey } from '../../contract'
import { implicitOntology } from '../../compose/ontology'
import { effectiveViews } from '../../compose/views'
import { FieldPolicy } from './fieldPolicy'

type Fields = NonNullable<ManifestContext['fields']>

const ENTITIES = ['node', 'link', 'activity'] as const

export type Withheld = Record<typeof ENTITIES[number], number>

/**
 * effectiveManifest
 *
 * @description The manifest as a viewer will see it: each context's field lists narrowed to what the operator's
 *              field policy lets through, descriptors kept for the fields that pass. Without a policy, a context's
 *              declared fields are its policy, so nothing changes. A context that declares no list gets the
 *              policy's list.
 */

export const effectiveFields = (declared: ManifestContext['fields'], policy: FieldPolicy | undefined): ManifestContext['fields'] => {
  if (!policy) { return declared }
  const out: Fields = {}
  ENTITIES.forEach((entity) => {
    const allowed = policy[entity] || []
    const list: FieldRef[] | undefined = declared?.[entity]
    const effective = list ? list.filter((ref) => allowed.includes(fieldKey(ref))) : (policy[entity] ? [...allowed] : undefined)
    if (effective) { out[entity] = effective }
  })
  return out
}

// How many declared fields per entity the policy keeps from the viewer.
export const withheldFields = (declared: ManifestContext['fields'], policy: FieldPolicy | undefined): Withheld => {
  const out: Withheld = { node: 0, link: 0, activity: 0 }
  if (!policy) { return out }
  ENTITIES.forEach((entity) => {
    const allowed = policy[entity] || []
    out[entity] = (declared?.[entity] || []).filter((ref) => !allowed.includes(fieldKey(ref))).length
  })
  return out
}

export const effectiveManifest = (manifest: Manifest, policy: FieldPolicy | undefined): Manifest => (!policy ? manifest : {
  ...manifest,
  contexts: manifest.contexts.map((context) => ({ ...context, fields: effectiveFields(context.fields, policy) })),
})

export interface ViewConfig {
  // By `*` for every context, or `<oracle>/<context>`.
  overlays: Record<string, ViewOverlay>
  assets: Asset[]
}

export type ViewReport = (where: string, problems: string[]) => void

/**
 * withViews
 *
 * @description Each context's views as viewers get them: the source's, then the operator's overlay for every context,
 *              then the one for this context, merged by id; a view that names undeclared properties, types or
 *              relations, or assets outside the catalogue, is left out and reported. Run after the field policy, so
 *              a view cannot depend on a withheld field.
 */

export const withViews = (manifest: Manifest, config: ViewConfig, report: ViewReport = () => {}): Manifest => {
  const assets = new Map(config.assets.map((asset) => [asset.id, asset]))
  return {
    ...manifest,
    contexts: manifest.contexts.map((context) => {
      const { views: declared, ...rest } = context
      const where = `${manifest.oracle.id}/${context.id}`
      const implicit = implicitOntology(context)
      const views = effectiveViews(declared, [config.overlays['*'], config.overlays[where]], {
        properties: new Set((context.fields?.node ?? []).map(fieldKey)),
        types: new Set((implicit.entities ?? []).map((type) => type.type)),
        relations: new Set((implicit.relations ?? []).map((type) => type.type)),
        assets,
      }, (view, problems) => report(`${where} view ${view}`, problems))
      return views.length ? { ...rest, views } : rest
    }),
  }
}
