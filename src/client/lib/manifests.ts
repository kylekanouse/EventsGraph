import { Manifest, ManifestSchema } from '../../contract'

// Manifests that fail validation are left out.
export const fetchManifests = async (): Promise<Manifest[]> => {
  const response = await fetch('/api/oracles')
  if (!response.ok) { throw new Error(`GET /api/oracles: ${response.status}`) }
  const body = await response.json() as { oracles?: unknown[] }
  return (body.oracles || []).flatMap((manifest) => {
    const checked = ManifestSchema.safeParse(manifest)
    return checked.success ? [checked.data] : []
  })
}
