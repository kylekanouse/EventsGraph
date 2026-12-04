import fs from 'fs'
import { search } from 'jmespath'
import { z } from '../../contract/zod'
import { LegacyActionSchema, SourceContextSchema, AssetSchema, EntityTypeSchema, ExpressionSchema, FeaturedEntrySchema, IntentSchema, MAX_FEATURED, ManifestContextSchema, OperationSchema, ResolverSchema, TranslationSchema, ViewOverlaySchema } from '../../contract'
import { compile } from '../../compose/translate/expression'
import { compileProjection } from '../../compose/translate/project'
import { compileTranslation } from '../../compose/translate/translate'
import { logger } from '../platform/logger'

const Keys = z.array(z.string().min(1).max(100)).max(100)

const SourceId = z.string().min(1).max(100).regex(/^[a-z0-9][a-z0-9._-]*$/, 'lowercase letters, digits, dot, dash or underscore')

const EnvName = z.string().regex(/^[A-Z_][A-Z0-9_]*$/)

const FieldPolicyObject = z.object({ node: Keys.optional(), link: Keys.optional(), activity: Keys.optional() }).strict()

const FieldPolicy = FieldPolicyObject.default({})

// Read actions this source may run, and actions to treat as writes. Nothing by default.
const ActionPolicy = z.object({ allow: Keys.default([]), write: Keys.default([]) }).strict().default({ allow: [], write: [] })

// A remote source's writes may also be allowed, each only after a person agrees to it. None by default.
const RemoteActionPolicy = z.object({ allow: Keys.default([]), write: Keys.default([]), allowWrite: Keys.default([]) }).strict().default({ allow: [], write: [], allowWrite: [] })

// Events Graph calls only the base URLs listed here, never one a browser supplies.
export const RemoteSourceConfigSchema = z.object({
  id: SourceId,
  adapter: z.literal('http-sse'),
  baseUrl: z.string().url().refine((url) => /^https?:\/\//.test(url), 'http or https'),
  label: z.string().max(200).optional(),
  authTokenEnv: EnvName.optional(),
  timeoutMs: z.number().int().positive().max(120000).default(10000),
  idleTimeoutMs: z.number().int().positive().max(600000).default(45000),
  maxMessageBytes: z.number().int().positive().max(16 * 1024 * 1024).default(1024 * 1024),
  maxMessagesPerSecond: z.number().positive().max(10000).default(200),
  maxReconnects: z.number().int().nonnegative().max(100).default(5),
  // attrs keys that may reach the browser; every other attrs key is dropped. None by default.
  fieldPolicy: FieldPolicy,
  actions: RemoteActionPolicy,
}).strict()

const JmesPath = z.string().min(1).max(2000).refine((expression) => {
  try { search({}, expression); return true } catch { return false }
}, 'not a valid JMESPath expression')

const McpContextSchema = z.object({
  id: z.string().min(1).max(100),
  label: z.string().max(200).optional(),
  tool: z.string().min(1).max(200).optional(),
  resource: z.string().min(1).max(2000).optional(),
  // Without a mapping, the tool or resource must answer with a contract snapshot or a { nodes, links } graph.
  mapping: z.object({ nodes: JmesPath, links: JmesPath.optional() }).strict().optional(),
  subscribe: z.boolean().default(false),
  // Not read since contract 7: expression comes from meaning.
  encoding: z.unknown().optional(),
  // What the fields and kinds mean, said by the operator since an MCP server cannot say it.
  fields: ManifestContextSchema.shape.fields,
  kinds: ManifestContextSchema.shape.kinds,
  views: ManifestContextSchema.shape.views,
  // What may be asked of the context's entities, served as intents.
  actions: z.array(LegacyActionSchema).max(50).optional(),
  // The tool each action that runs on the server calls. `arguments` is evaluated over { target, params }; `result`
  // maps the tool's answer to details or to nodes and links to add. Without `result` the tool answers in the contract.
  actionTools: z.record(z.string().min(1).max(100), z.object({
    tool: z.string().min(1).max(200),
    arguments: JmesPath.optional(),
    result: z.object({ details: JmesPath.optional(), nodes: JmesPath.optional(), links: JmesPath.optional() }).strict().optional(),
  }).strict()).optional(),
}).strict()
  .refine((c) => (c.tool === undefined) !== (c.resource === undefined), 'a context names either a tool or a resource')
  .refine((c) => !c.subscribe || c.resource !== undefined, 'only a resource can be subscribed to')
  .refine((c) => SourceContextSchema.safeParse({ id: c.id, label: '', streamable: false, fields: c.fields, kinds: c.kinds, views: c.views, actions: c.actions }).success, 'fields, kinds, views or actions break the manifest rules')
  .refine((c) => (c.actions || []).every((action) => action.effect === 'navigate' || c.actionTools?.[action.id] !== undefined), 'every action that runs on the server needs an actionTools entry')

const McpTransportSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('stdio'),
    command: z.string().min(1).max(1000),
    args: z.array(z.string().max(1000)).max(100).default([]),
    cwd: z.string().max(1000).optional(),
    // Names of this server's environment variables to pass on; the process gets nothing else but a minimal default set.
    passEnv: z.array(EnvName).max(50).default([]),
  }).strict(),
  z.object({
    type: z.literal('http'),
    url: z.string().url().refine((url) => /^https?:\/\//.test(url), 'http or https'),
    authTokenEnv: EnvName.optional(),
  }).strict(),
])

// The command or URL comes from this file only, never from a browser.
export const McpSourceConfigSchema = z.object({
  id: SourceId,
  adapter: z.literal('mcp'),
  label: z.string().max(200).optional(),
  transport: McpTransportSchema,
  contexts: z.array(McpContextSchema).min(1).max(100),
  timeoutMs: z.number().int().positive().max(120000).default(10000),
  maxMessageBytes: z.number().int().positive().max(16 * 1024 * 1024).default(1024 * 1024),
  // A subscribed resource is re-read at most this often, however often it reports a change.
  minReadIntervalMs: z.number().int().nonnegative().max(60000).default(250),
  fieldPolicy: FieldPolicy,
  actions: ActionPolicy,
}).strict()

// An operator-named URL. `{since:N}` becomes the ISO time N seconds ago, `{value}` the value a resolver sends, and
// `{=expression}` what the expression reads from an intent's target and params. Only the path and query can vary.
const PLACEHOLDER = /\{since:\d+\}|\{value\}|\{=[^{}]+\}/g

const EndpointUrl = z.string().max(2000).refine((url) => {
  try { return /^https?:$/.test(new URL(url.replace(PLACEHOLDER, 'x')).protocol) } catch { return false }
}, 'an http or https URL').refine((url) => !/\{/.test(url.replace(PLACEHOLDER, '')), 'unknown placeholder')
  .refine((url) => { const origin = /^https?:\/\/[^/?#]*/.exec(url)?.[0] ?? ''; return !origin.includes('{') }, 'placeholders only after the host')
  .refine((url) => { try { (url.match(/\{=([^{}]+)\}/g) ?? []).forEach((m) => compile(m.slice(2, -1))); return true } catch { return false } }, 'an expression in the URL cannot be read')

const AnnounceSchema = z.object({
  added: z.string().min(1).max(100).optional(),
  merged: z.string().min(1).max(100).optional(),
  changed: z.string().min(1).max(100).optional(),
  property: z.string().min(1).max(100).optional(),
  occurrence: z.string().min(1).max(100),
}).strict().refine((rule) => [rule.added, rule.merged, rule.changed].filter(Boolean).length === 1, 'one of added, merged or changed')
  .refine((rule) => !rule.changed || !!rule.property, 'changed needs the property that changes')

const AggregateSchema = z.object({
  type: z.string().min(1).max(100),
  relation: z.string().min(1).max(100),
  count: z.string().min(1).max(100).optional(),
  centroid: z.object({ lat: z.string().min(1).max(100), lon: z.string().min(1).max(100) }).strict().optional(),
}).strict()

// Read intents only: writes wait for their own gate.
const ReadIntents = z.array(IntentSchema).max(50).default([]).refine((intents) => intents.every((intent) => intent.effect === 'read'), 'only read intents can be declared here')

const TransportSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('http-json'), endpoint: z.string().min(1).max(100), intervalSec: z.number().min(5).max(86400), timeoutMs: z.number().int().positive().max(120000).default(10000) }).strict(),
  // A snapshot from `snapshot` first, if named, then each message pushed on the socket.
  z.object({ kind: z.literal('ws-json'), endpoint: z.string().min(1).max(100), snapshot: z.string().min(1).max(100).optional() }).strict(),
  // A file the operator names, one JSON value per line, read as it grows.
  z.object({ kind: z.literal('json-lines'), file: z.string().min(1).max(500), from: z.enum(['start', 'end']).default('end'), intervalMs: z.number().int().min(100).max(60000).default(1000) }).strict(),
])

const InputSchema = z.object({
  id: SourceId,
  label: z.string().max(200).optional(),
  transport: TransportSchema,
  translate: TranslationSchema,
  operations: z.array(OperationSchema).max(20).default([]),
  // Pushed and streamed entities are kept this long after they were last reported; polled ones until the next poll.
  keepSec: z.number().positive().max(30 * 86400).default(86400),
}).strict()

export const TranslatedSourceConfigSchema = z.object({
  id: SourceId,
  adapter: z.literal('translated'),
  label: z.string().max(200).optional(),
  description: z.string().max(2000).optional(),
  endpoints: z.record(z.string().min(1).max(100), EndpointUrl).default({}),
  // In precedence order: the first input's values win where sources differ.
  inputs: z.array(InputSchema).min(1).max(20),
  resolvers: z.array(ResolverSchema).max(20).default([]),
  // Types whose properties' merge rules and tolerances the world follows.
  types: z.array(EntityTypeSchema).max(100).default([]),
  announce: z.array(AnnounceSchema).max(20).default([]),
  intents: ReadIntents,
  // A node per input saying how it is doing.
  health: z.boolean().default(false),
  context: z.object({
    id: z.string().min(1).max(100),
    label: z.string().max(200),
    fields: ManifestContextSchema.shape.fields,
    kinds: ManifestContextSchema.shape.kinds,
    // Not read since contract 7: expression comes from meaning.
    encoding: z.unknown().optional(),
    views: ManifestContextSchema.shape.views,
    labels: z.record(z.string().min(1).max(100), ExpressionSchema).optional(),
    attrs: z.record(z.string().min(1).max(100), ExpressionSchema).optional(),
    aggregates: z.array(AggregateSchema).max(20).optional(),
    // Links out, per source: navigate actions whose URLs read the projection's attrs.
    actions: z.array(LegacyActionSchema).max(20).default([]).refine((actions) => actions.every((action) => action.effect === 'navigate'), 'only navigate actions; reads are intents'),
  }).strict(),
  // Without one, the context's declared fields are the policy.
  fieldPolicy: FieldPolicyObject.optional(),
  actions: ActionPolicy,
}).strict().superRefine((config, ctx) => {
  const issue = (path: Array<string | number>, message: string): void => { ctx.addIssue({ code: z.ZodIssueCode.custom, path, message }) }
  const inputs = new Set<string>()
  config.inputs.forEach((input, i) => {
    if (inputs.has(input.id)) { issue(['inputs', i, 'id'], `input ${input.id} appears twice`) }
    inputs.add(input.id)
    if (input.transport.kind !== 'json-lines' && !config.endpoints[input.transport.endpoint]) { issue(['inputs', i, 'transport'], `no endpoint ${input.transport.endpoint}`) }
    if (input.transport.kind === 'ws-json' && input.transport.snapshot && !config.endpoints[input.transport.snapshot]) { issue(['inputs', i, 'transport'], `no endpoint ${input.transport.snapshot}`) }
    try { compileTranslation(input.translate) } catch (err) { issue(['inputs', i, 'translate'], (err as Error).message) }
    input.operations.forEach((operation, j) => {
      if (!config.endpoints[operation.endpoint]) { issue(['inputs', i, 'operations', j], `no endpoint ${operation.endpoint}`) }
      if (!config.intents.some((intent) => intent.intent === operation.intent)) { issue(['inputs', i, 'operations', j], `no intent ${operation.intent}`) }
      try { compileTranslation(operation.translate) } catch (err) { issue(['inputs', i, 'operations', j, 'translate'], (err as Error).message) }
    })
  })
  config.resolvers.forEach((resolver, i) => {
    const named = resolver.kind === 'association' ? resolver.between : resolver.kind === 'service' ? [resolver.from, resolver.to] : []
    named.forEach((input) => { if (!inputs.has(input)) { issue(['resolvers', i], `no input ${input}`) } })
    if (resolver.kind === 'service') {
      if (!config.endpoints[resolver.endpoint]) { issue(['resolvers', i, 'endpoint'], `no endpoint ${resolver.endpoint}`) }
      try { compile(resolver.answer.key); if (resolver.answer.misfit) { compile(resolver.answer.misfit) } } catch (err) { issue(['resolvers', i, 'answer'], (err as Error).message) }
    }
  })
  try { compileProjection({ labels: config.context.labels, attrs: config.context.attrs }) } catch (err) { issue(['context'], (err as Error).message) }
})

export const COMPOSITE_ORACLE: string = 'composite'

// A composite context: member contexts of any sources, merged into one World every viewer shares.
export const CompositeConfigSchema = z.object({
  id: SourceId,
  label: z.string().max(200),
  // In precedence order: the first member's values win where members differ.
  sources: z.array(z.object({
    id: SourceId,
    label: z.string().max(200).optional(),
    oracle: z.string().min(1).max(100),
    context: z.string().min(1).max(100),
    params: z.record(z.string(), z.unknown()).default({}),
  }).strict()).min(1).max(20),
  endpoints: z.record(z.string().min(1).max(100), EndpointUrl).default({}),
  resolvers: z.array(ResolverSchema).max(20).default([]),
  types: z.array(EntityTypeSchema).max(100).default([]),
  announce: z.array(AnnounceSchema).max(20).default([]),
  intents: ReadIntents,
  // Which member action performs which intent.
  bindings: z.array(z.object({ intent: z.string().min(1).max(100), source: SourceId, action: z.string().min(1).max(100) }).strict()).max(50).default([]),
  // At most this many entities are shown; the longest known go first.
  cap: z.number().int().positive().max(100000).default(10000),
  fields: ManifestContextSchema.shape.fields,
  kinds: ManifestContextSchema.shape.kinds,
  // Not read since contract 7: expression comes from meaning.
  encoding: z.unknown().optional(),
  views: ManifestContextSchema.shape.views,
  labels: z.record(z.string().min(1).max(100), ExpressionSchema).optional(),
  attrs: z.record(z.string().min(1).max(100), ExpressionSchema).optional(),
  aggregates: z.array(AggregateSchema).max(20).optional(),
}).strict().superRefine((config, ctx) => {
  const issue = (path: Array<string | number>, message: string): void => { ctx.addIssue({ code: z.ZodIssueCode.custom, path, message }) }
  const members = new Set<string>()
  config.bindings.forEach((binding, i) => {
    if (!config.sources.some((m) => m.id === binding.source)) { issue(['bindings', i], `no member ${binding.source}`) }
    if (!config.intents.some((intent) => intent.intent === binding.intent)) { issue(['bindings', i], `no intent ${binding.intent}`) }
  })
  config.sources.forEach((source, i) => {
    if (members.has(source.id)) { issue(['sources', i, 'id'], `member ${source.id} appears twice`) }
    members.add(source.id)
    if (source.oracle.toLowerCase() === COMPOSITE_ORACLE) { issue(['sources', i, 'oracle'], 'a composite cannot contain a composite') }
  })
  config.resolvers.forEach((resolver, i) => {
    const named = resolver.kind === 'association' ? resolver.between : resolver.kind === 'service' ? [resolver.from, resolver.to] : []
    named.forEach((member) => { if (!members.has(member)) { issue(['resolvers', i], `no member ${member}`) } })
    if (resolver.kind === 'service' && !config.endpoints[resolver.endpoint]) { issue(['resolvers', i, 'endpoint'], `no endpoint ${resolver.endpoint}`) }
    if (resolver.kind === 'service') { try { compile(resolver.answer.key); if (resolver.answer.misfit) { compile(resolver.answer.misfit) } } catch (err) { issue(['resolvers', i, 'answer'], (err as Error).message) } }
  })
  try { compileProjection({ labels: config.labels, attrs: config.attrs }) } catch (err) { issue([], (err as Error).message) }
})

// `*` applies to every context; `<oracle>/<context>` to one, after `*`.
const OverlayKey = z.string().regex(/^(\*|[^/\s]+\/[^/\s]+)$/, '* or <oracle>/<context>')

export const SourcesConfigSchema = z.object({
  oracles: z.array(z.union([RemoteSourceConfigSchema, McpSourceConfigSchema, TranslatedSourceConfigSchema])).max(100).default([]),
  // Local files foundations may name by id, each with its credit; they extend and override the built-in catalogue.
  assets: z.array(AssetSchema).max(200).default([]),
  views: z.record(OverlayKey, ViewOverlaySchema).default({}),
  composites: z.array(CompositeConfigSchema).max(50).default([]),
  // Replaces Events Graph's own featured contexts; an empty list features none.
  featured: z.array(FeaturedEntrySchema).max(MAX_FEATURED).optional(),
}).strict().superRefine((config, ctx) => {
  const composites = new Set<string>()
  config.composites.forEach(({ id }, i) => {
    if (composites.has(id)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['composites', i], message: `composite ${id} appears twice` }) }
    composites.add(id)
  })
  if (config.oracles.some((oracle) => oracle.id === COMPOSITE_ORACLE)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['oracles'], message: `the id ${COMPOSITE_ORACLE} is the composite oracle's` }) }
  const seen = new Set<string>()
  config.assets.forEach(({ id }, i) => {
    if (seen.has(id)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['assets', i], message: `asset ${id} appears twice` }) }
    seen.add(id)
  })
})

export type RemoteSourceConfig = z.infer<typeof RemoteSourceConfigSchema>
export type McpSourceConfig = z.infer<typeof McpSourceConfigSchema>
export type McpContextConfig = McpSourceConfig['contexts'][number]
export type TranslatedSourceConfig = z.infer<typeof TranslatedSourceConfigSchema>
export type CompositeConfig = z.infer<typeof CompositeConfigSchema>
export type SourcesConfig = z.infer<typeof SourcesConfigSchema>

export const DEFAULT_SOURCES_PATH: string = 'src/server/sources.json'

const NONE: SourcesConfig = { oracles: [], assets: [], views: {}, composites: [] }

const sourcesPath = (): string => process.env.EVENTSGRAPH_SOURCES_FILE || DEFAULT_SOURCES_PATH

// A missing file is a configuration with no remote sources.
export const readSourcesConfig = (path: string = sourcesPath()): { ok: true, config: SourcesConfig } | { ok: false, reason: string } => {
  if (!fs.existsSync(path)) { return { ok: true, config: NONE } }
  try {
    const result = SourcesConfigSchema.safeParse(JSON.parse(fs.readFileSync(path, 'utf8')))
    if (result.success) { return { ok: true, config: result.data } }
    logger.error({ path, issues: result.error.issues }, 'sources: invalid configuration')
    return { ok: false, reason: `${path} is invalid: ${result.error.issues.slice(0, 3).map((issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`).join('; ')}` }
  } catch (err) {
    logger.error({ path, err }, 'sources: unreadable configuration')
    return { ok: false, reason: `${path} could not be read: ${(err as Error).message}` }
  }
}

// An invalid file is reported and ignored rather than stopping the server.
export const loadSourcesConfig = (path: string = sourcesPath()): SourcesConfig => {
  const read = readSourcesConfig(path)
  return read.ok ? read.config : NONE
}
