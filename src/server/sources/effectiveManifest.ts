import { Manifest, ManifestContext } from '../../contract'
import { FieldPolicy } from './fieldPolicy'

type Fields = NonNullable<ManifestContext['fields']>

const ENTITIES = ['node', 'link', 'activity'] as const

/**
 * effectiveManifest
 *
 * @description The manifest as a viewer will see it: each context's field lists narrowed to what the operator's
 *              field policy lets through. Without a policy, a context's declared fields are its policy, so nothing
 *              changes. A context that declares no list gets the policy's list.
 */

export const effectiveFields = (declared: ManifestContext['fields'], policy: FieldPolicy | undefined): ManifestContext['fields'] => {
  if (!policy) { return declared }
  const out: Fields = {}
  ENTITIES.forEach((entity) => {
    const allowed = policy[entity] || []
    const list = declared?.[entity]
    const effective = list ? list.filter((key) => allowed.includes(key)) : (policy[entity] ? [...allowed] : undefined)
    if (effective) { out[entity] = effective }
  })
  return out
}

export const effectiveManifest = (manifest: Manifest, policy: FieldPolicy | undefined): Manifest => (!policy ? manifest : {
  ...manifest,
  contexts: manifest.contexts.map((context) => ({ ...context, fields: effectiveFields(context.fields, policy) })),
})
