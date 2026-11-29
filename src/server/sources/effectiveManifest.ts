import { FieldRef, Manifest, ManifestContext, fieldKey } from '../../contract'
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
