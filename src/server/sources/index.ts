import { DEFAULT_LIMITS, Ontology } from '../../contract'
import { DEFAULT_POLICY, SourcePolicy } from './boundary'
import { McpSourceConfig, RemoteSourceConfig, SourcesConfig, TranslatedSourceConfig } from './config'
import TranslatedOracle, { TranslatedDeps } from './translated/TranslatedOracle'
import { inProcessOracles } from './inprocess'
import { catalogueOf } from './catalogue'
import McpOracle, { McpDeps } from './McpOracle'
import OracleRegistry from './OracleRegistry'
import RemoteHttpSseOracle, { RemoteDeps } from './RemoteHttpSseOracle'

export const policyFor = (config: RemoteSourceConfig | McpSourceConfig | TranslatedSourceConfig): SourcePolicy => ({
  ...DEFAULT_POLICY,
  limits: DEFAULT_LIMITS,
  fieldPolicy: config.fieldPolicy,
  actions: { allow: config.actions.allow, write: config.actions.write },
  maxPayloadsPerSecond: config.adapter === 'http-sse' ? config.maxMessagesPerSecond : DEFAULT_POLICY.maxPayloadsPerSecond,
})

export interface RegistryDeps {
  remote?: RemoteDeps
  mcp?: McpDeps
  translated?: TranslatedDeps
}

// The in-process oracles, then the configured sources in file order; a configured id already taken is ignored.
export const buildRegistry = (config: SourcesConfig = { oracles: [], assets: [], views: {} }, deps: RegistryDeps = {}, ontology?: Ontology): OracleRegistry => {
  const registry = new OracleRegistry({ overlays: config.views, assets: catalogueOf(config.assets) }, ontology)
  inProcessOracles().forEach((oracle) => registry.register(oracle))
  config.oracles.forEach((source) => {
    const adapter = source.adapter === 'mcp' ? new McpOracle(source, deps.mcp)
      : source.adapter === 'translated' ? new TranslatedOracle(source, deps.translated)
        : new RemoteHttpSseOracle(source, deps.remote)
    registry.register(adapter, policyFor(source))
  })
  return registry
}
