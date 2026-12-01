import { Asset, FieldRef, Manifest, ManifestContext, Ontology, ViewOverlay, entityType, fieldKey, occurrenceType, relationType } from '../../contract'
import { implicitOntology } from '../../compose/ontology'
import { effectiveViews } from '../../compose/views'
import { FieldPolicy } from '../../compose/policy/fieldPolicy'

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

const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([x], [y]) => x.localeCompare(y))) : v)

const defined = <T extends object>(value: T): T => Object.fromEntries(Object.entries(value).filter(([, v]) => v !== undefined)) as T

/**
 * withOntology
 *
 * @description Each context as the ontology sees it, which outranks the source: its kinds take their types' labels,
 *              plurals and starting visibility, relations and occurrences theirs, and its encoding ends with each
 *              type's look, so the same type reads and looks the same in every context.
 */

export const withOntology = (manifest: Manifest, ontology: Ontology): Manifest => ({
  ...manifest,
  contexts: manifest.contexts.map((context) => {
    const implicit = implicitOntology(context)
    const nodeTypes = (implicit.entities ?? []).map((t) => entityType(ontology, t.type)).filter((t): t is NonNullable<typeof t> => !!t)
    const relationTypes = (implicit.relations ?? []).map((t) => relationType(ontology, t.type)).filter((t): t is NonNullable<typeof t> => !!t)
    const occurrenceTypes = (implicit.occurrences ?? []).map((t) => occurrenceType(ontology, t.type)).filter((t): t is NonNullable<typeof t> => !!t)
    if (!nodeTypes.length && !relationTypes.length && !occurrenceTypes.length) { return context }
    const node = nodeTypes.map((type) => {
      const declared = context.kinds?.node?.find((k) => k.kind === type.type)
      return defined({ ...declared, kind: type.type, label: type.label ?? declared?.label, plural: type.plural ?? declared?.plural, hidden: type.layer?.hidden ?? declared?.hidden })
    })
    const link = relationTypes.map((type) => {
      const declared = context.kinds?.link?.find((k) => k.kind === type.type)
      return defined({ ...declared, kind: type.type, label: type.label ?? declared?.label, inverseLabel: type.inverseLabel ?? declared?.inverseLabel })
    })
    const activity = occurrenceTypes.map((type) => {
      const declared = context.kinds?.activity?.find((k) => k.kind === type.type)
      return defined({ ...declared, kind: type.type, label: type.label ?? declared?.label, outcome: type.outcome ?? declared?.outcome, retain: type.retain ?? declared?.retain })
    })
    // A type's look is often this context's own rule, taken from it; appending it again would list it twice.
    const own = new Set([...(context.encoding?.nodes ?? []), ...(context.encoding?.links ?? [])].map((rule) => canonical(rule)))
    const nodeRules = nodeTypes.flatMap((type) => type.encoding ? [{ match: { kind: type.type }, ...type.encoding }] : []).filter((rule) => !own.has(canonical(rule)))
    const linkRules = relationTypes.flatMap((type) => type.encoding ? [{ match: { kind: type.type }, ...type.encoding }] : []).filter((rule) => !own.has(canonical(rule)))
    const encoding = nodeRules.length || linkRules.length
      ? { ...context.encoding, nodes: [...(context.encoding?.nodes ?? []), ...nodeRules], links: [...(context.encoding?.links ?? []), ...linkRules] }
      : context.encoding
    return { ...context, kinds: defined({ ...context.kinds, node: node.length ? node : context.kinds?.node, link: link.length ? link : context.kinds?.link, activity: activity.length ? activity : context.kinds?.activity }), ...(encoding ? { encoding } : {}) }
  }),
})
