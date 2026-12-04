import { DEFAULT_LIMITS, Ontology } from '../../contract'
import { DEFAULT_POLICY, SourcePolicy } from './boundary'
import { McpSourceConfig, RemoteSourceConfig, SourcesConfig, TranslatedSourceConfig } from './config'
import TranslatedOracle, { TranslatedDeps } from './translated/TranslatedOracle'
import CompositeOracle, { CompositeDeps, SourcePort } from '../world/CompositeOracle'
import { inProcessOracles } from './inprocess'
import { catalogueOf } from './catalogue'
import { builtinOntology, builtinSources } from './builtin'
import McpOracle, { McpDeps } from './McpOracle'
import OracleRegistry from './OracleRegistry'
import RemoteHttpSseOracle, { RemoteDeps } from './RemoteHttpSseOracle'

export const policyFor = (config: RemoteSourceConfig | McpSourceConfig | TranslatedSourceConfig): SourcePolicy => ({
  ...DEFAULT_POLICY,
  limits: DEFAULT_LIMITS,
  fieldPolicy: config.fieldPolicy,
  actions: { allow: config.actions.allow, write: config.actions.write, ...(config.adapter === 'http-sse' ? { allowWrite: config.actions.allowWrite } : {}) },
  maxPayloadsPerSecond: config.adapter === 'http-sse' ? config.maxMessagesPerSecond : DEFAULT_POLICY.maxPayloadsPerSecond,
})

export interface RegistryDeps {
  remote?: RemoteDeps
  mcp?: McpDeps
  translated?: TranslatedDeps
  composite?: CompositeDeps
}

// The composite oracle reaches members through the registry, so their payloads pass their own boundary and policy.
export const portOf = (registry: OracleRegistry): SourcePort => ({
  context: (oracle, context) => registry.servedContext(oracle, context),
  open: async (request, sink, subscriber) => (await registry.prepare(request)).start(sink, undefined, subscriber),
  run: async (source, request, target, caller) => {
    const prepared = await registry.prepareAction({ oracleId: source.oracle, contextId: source.context }, request, target, caller)
    // A write runs only through a session, after the person agrees; a composite has no way to ask.
    if (prepared.effect === 'write') { throw new Error(`${request.intent} is a write, and a composite runs no writes`) }
    return prepared.run()
  },
})

// The in-process oracles, then the configured sources in file order; a configured id already taken is ignored.
export const buildRegistry = (config: SourcesConfig = { oracles: [], assets: [], views: {}, composites: [] }, deps: RegistryDeps = {}, ontology?: Ontology): OracleRegistry => {
  const registry = new OracleRegistry({ overlays: config.views, assets: catalogueOf(config.assets) }, ontology, builtinOntology())
  inProcessOracles().forEach((oracle) => registry.register(oracle))
  // Shipped with Events Graph like the in-process oracles, so their reads may run as theirs do.
  builtinSources().filter((source) => !config.oracles.some((configured) => configured.id === source.id))
    .forEach((source) => registry.register(new TranslatedOracle(source, deps.translated), { ...policyFor(source), actions: undefined }))
  config.oracles.forEach((source) => {
    const adapter = source.adapter === 'mcp' ? new McpOracle(source, deps.mcp)
      : source.adapter === 'translated' ? new TranslatedOracle(source, deps.translated)
        : new RemoteHttpSseOracle(source, deps.remote)
    registry.register(adapter, policyFor(source))
  })
  if (config.composites.length) { registry.register(new CompositeOracle(config.composites, portOf(registry), deps.composite)) }
  return registry
}
