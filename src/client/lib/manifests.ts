import { Manifest, ManifestSchema } from '../../contract'

// Declared fields the server withholds, per oracle, context and entity.
export type Withheld = Record<string, Record<string, Partial<Record<'node' | 'link' | 'activity', number>>>>

// Manifests that fail validation are left out.
export const fetchOracles = async (): Promise<{ manifests: Manifest[], withheld: Withheld }> => {
  const response = await fetch('/api/oracles')
  if (!response.ok) { throw new Error(`GET /api/oracles: ${response.status}`) }
  const body = await response.json() as { oracles?: unknown[], withheld?: Withheld }
  const manifests = (body.oracles || []).flatMap((manifest) => {
    const checked = ManifestSchema.safeParse(manifest)
    return checked.success ? [checked.data] : []
  })
  return { manifests, withheld: body.withheld && typeof body.withheld === 'object' ? body.withheld : {} }
}

export const fetchManifests = async (): Promise<Manifest[]> => (await fetchOracles()).manifests
