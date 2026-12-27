import { FeaturedEntry, Manifest, OpenFeedRequest } from '../../contract'

export interface StartHere {
  title: string
  source: string
  request: OpenFeedRequest
}

/**
 * startHere
 *
 * @description What an empty screen offers a newcomer: the first context the server features that a manifest serves.
 */

export const startHere = (featured: ReadonlyArray<FeaturedEntry>, manifests: ReadonlyArray<Manifest>): StartHere | undefined => {
  for (const entry of featured) {
    const manifest = manifests.find((candidate) => candidate.oracle.id === entry.oracle)
    const context = manifest?.contexts.find((candidate) => candidate.id === entry.context)
    if (!manifest || !context) { continue }
    return {
      title: entry.label ?? context.label,
      source: manifest.oracle.label,
      request: { oracle: entry.oracle, context: entry.context, params: entry.params ?? {} },
    }
  }
  return undefined
}
