import { DEFAULT_LIMITS, Ontology } from '../../contract'
import { DEFAULT_POLICY, SourcePolicy } from './boundary'
import { COMPOSITE_ORACLE, McpSourceConfig, RemoteSourceConfig, SourcesConfig, TranslatedSourceConfig, readSourcesConfig } from './config'
import TranslatedOracle, { TranslatedDeps } from './translated/TranslatedOracle'
import CompositeOracle, { CompositeDeps, SourcePort } from '../world/CompositeOracle'
import { inProcessOracles } from './inprocess'
import { catalogueOf } from './catalogue'
import { builtinFeatured, builtinOntology, builtinSources } from './builtin'
import { FeaturedContexts } from './featured'
import { readOperatorOntology } from './ontology'
import McpOracle, { McpDeps } from './McpOracle'
import OracleRegistry, { ConfiguredSource, Reconfigured } from './OracleRegistry'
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

const EMPTY: SourcesConfig = { oracles: [], assets: [], views: {}, composites: [] }

const viewsOf = (config: SourcesConfig) => ({ overlays: config.views, assets: catalogueOf(config.assets) })

// The built-in sources a configured one does not shadow, then the configured sources in file order, then the composite.
export const configuredSources = (config: SourcesConfig, deps: RegistryDeps, registry: OracleRegistry): ConfiguredSource[] => [
  // Shipped with Events Graph like the in-process oracles, so their reads may run as theirs do.
  ...builtinSources().filter((source) => !config.oracles.some((configured) => configured.id === source.id)).map((source): ConfiguredSource => ({
    id: source.id, signature: JSON.stringify(['builtin', source]), policy: { ...policyFor(source), actions: undefined },
    create: () => new TranslatedOracle(source, deps.translated),
  })),
  ...config.oracles.map((source): ConfiguredSource => ({
    id: source.id, signature: JSON.stringify(source), policy: policyFor(source),
    create: () => source.adapter === 'mcp' ? new McpOracle(source, deps.mcp)
      : source.adapter === 'translated' ? new TranslatedOracle(source, deps.translated)
        : new RemoteHttpSseOracle(source, deps.remote),
  })),
  ...(config.composites.length ? [{
    id: COMPOSITE_ORACLE, signature: JSON.stringify(config.composites), policy: DEFAULT_POLICY,
    create: () => new CompositeOracle(config.composites, portOf(registry), deps.composite),
  }] : []),
]

// The in-process oracles, registered for good, then the configured sources.
export const buildRegistry = (config: SourcesConfig = EMPTY, deps: RegistryDeps = {}, ontology?: Ontology): OracleRegistry => {
  const registry = new OracleRegistry(viewsOf(config), ontology, builtinOntology())
  inProcessOracles().forEach((oracle) => registry.register(oracle))
  registry.reconfigure({ sources: configuredSources(config, deps, registry) })
  return registry
}

export type Reloaded = { ok: true, changes: Reconfigured } | { ok: false, reason: string }

// Reads the sources file and the ontology file again. Either one invalid refuses the reload, and what runs is kept.
export const reloadSources = (target: { registry: OracleRegistry, featured: FeaturedContexts, deps?: RegistryDeps, sourcesPath?: string, ontologyPath?: string }): Reloaded => {
  const config = readSourcesConfig(target.sourcesPath)
  if (!config.ok) { return config }
  const ontology = readOperatorOntology(target.ontologyPath)
  if (!ontology.ok) { return ontology }
  const changes = target.registry.reconfigure({ sources: configuredSources(config.config, target.deps ?? {}, target.registry), views: viewsOf(config.config), ontology: ontology.ontology })
  target.featured.replace(config.config.featured ?? builtinFeatured())
  return { ok: true, changes }
}
