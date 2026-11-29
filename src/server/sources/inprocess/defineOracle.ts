import { CONTRACT_VERSION, EMPTY_PARAMS_SCHEMA, EncodingProfile, Manifest, ManifestContext, ManifestSchema, ParamsSchema } from '../../../contract'
import { Close, OracleAdapter, PayloadSink } from '../OracleAdapter'

export interface ContextDefinition {
  id: string
  label: string
  streamable: boolean
  params?: ParamsSchema
  encoding?: EncodingProfile
  // Attrs keys this context sends, named or described; the feed boundary drops any other.
  fields?: ManifestContext['fields']
  kinds?: ManifestContext['kinds']
  open(params: Record<string, unknown>, sink: PayloadSink): Close
}

export interface OracleDefinition {
  id: string
  label: string
  description?: string
  contexts: ContextDefinition[]
}

/**
 * defineOracle
 *
 * @description An in-process oracle as plain data: its manifest is derived from the definition and checked once,
 *              when the module loads.
 */

export const defineOracle = (definition: OracleDefinition): OracleAdapter => {

  const manifest: Manifest = ManifestSchema.parse({
    contractVersion: CONTRACT_VERSION,
    oracle: { id: definition.id, label: definition.label, ...(definition.description ? { description: definition.description } : {}) },
    contexts: definition.contexts.map(({ open: _open, params, ...context }) => ({ ...context, params: params ?? EMPTY_PARAMS_SCHEMA })),
  })

  return {
    id: definition.id,
    manifest: () => manifest,
    open: (context, params, sink) => {
      const found = definition.contexts.find((candidate) => candidate.id === context.id)
      if (!found) { throw new Error(`${definition.id} has no context ${context.id}`) }
      return found.open(params, sink)
    },
  }
}
