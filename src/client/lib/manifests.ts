import { Asset, AssetSchema, CONTRACT_VERSION, Manifest, ManifestSchema, Ontology, OntologySchema } from '../../contract'

// Declared fields the server withholds, per oracle, context and entity.
export type Withheld = Record<string, Record<string, Partial<Record<'node' | 'link' | 'activity', number>>>>

export class ContractMismatch extends Error {}

export interface Oracles {
  manifests: Manifest[]
  withheld: Withheld
  ontology?: Ontology
  // The catalogue foundations name assets from; entries outside the contract are left out.
  assets: Asset[]
}

// Manifests that fail validation are left out. A server speaking another contract is refused outright: its feeds
// would fail message by message.
export const fetchOracles = async (): Promise<Oracles> => {
  const response = await fetch('/api/oracles')
  if (!response.ok) { throw new Error(`GET /api/oracles: ${response.status}`) }
  const body = await response.json() as { contractVersion?: unknown, oracles?: unknown[], withheld?: Withheld, ontology?: unknown, assets?: unknown[] }
  if (body.contractVersion !== CONTRACT_VERSION) {
    const said = typeof body.contractVersion === 'string' ? `contract ${body.contractVersion}` : 'an older contract'
    throw new ContractMismatch(`This server speaks ${said}; this viewer needs contract ${CONTRACT_VERSION}. Update the server, or use the viewer it serves.`)
  }
  const manifests = (body.oracles || []).flatMap((manifest) => {
    const checked = ManifestSchema.safeParse(manifest)
    return checked.success ? [checked.data] : []
  })
  const ontology = OntologySchema.safeParse(body.ontology)
  const assets = (Array.isArray(body.assets) ? body.assets : []).flatMap((asset) => {
    const checked = AssetSchema.safeParse(asset)
    return checked.success ? [checked.data] : []
  })
  return { manifests, withheld: body.withheld && typeof body.withheld === 'object' ? body.withheld : {}, assets, ...(ontology.success ? { ontology: ontology.data } : {}) }
}

export const fetchManifests = async (): Promise<Manifest[]> => (await fetchOracles()).manifests
