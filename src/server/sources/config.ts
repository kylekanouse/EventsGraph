import fs from 'fs'
import { search } from 'jmespath'
import { z } from 'zod'
import { ActionDescriptorSchema, AssetSchema, EncodingProfileSchema, ManifestContextSchema, ViewOverlaySchema } from '../../contract'
import { logger } from '../platform/logger'

const Keys = z.array(z.string().min(1).max(100)).max(100)

const SourceId = z.string().min(1).max(100).regex(/^[a-z0-9][a-z0-9._-]*$/, 'lowercase letters, digits, dot, dash or underscore')

const EnvName = z.string().regex(/^[A-Z_][A-Z0-9_]*$/)

const FieldPolicy = z.object({ node: Keys.optional(), link: Keys.optional(), activity: Keys.optional() }).strict().default({})

// Read actions this source may run, and actions to treat as writes. Nothing by default.
const ActionPolicy = z.object({ allow: Keys.default([]), write: Keys.default([]) }).strict().default({})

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
  actions: ActionPolicy,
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
  encoding: EncodingProfileSchema.optional(),
  // What the fields and kinds mean, said by the operator since an MCP server cannot say it.
  fields: ManifestContextSchema.innerType().shape.fields,
  kinds: ManifestContextSchema.innerType().shape.kinds,
  actions: z.array(ActionDescriptorSchema).max(50).optional(),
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
  .refine((c) => ManifestContextSchema.safeParse({ id: c.id, label: '', streamable: false, fields: c.fields, kinds: c.kinds, actions: c.actions }).success, 'fields, kinds or actions break the manifest rules')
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

// `*` applies to every context; `<oracle>/<context>` to one, after `*`.
const OverlayKey = z.string().regex(/^(\*|[^/\s]+\/[^/\s]+)$/, '* or <oracle>/<context>')

export const SourcesConfigSchema = z.object({
  oracles: z.array(z.discriminatedUnion('adapter', [RemoteSourceConfigSchema, McpSourceConfigSchema])).max(100).default([]),
  // Local files foundations may name by id, each with its credit; they extend and override the built-in catalogue.
  assets: z.array(AssetSchema).max(200).default([]),
  views: z.record(OverlayKey, ViewOverlaySchema).default({}),
}).strict().superRefine((config, ctx) => {
  const seen = new Set<string>()
  config.assets.forEach(({ id }, i) => {
    if (seen.has(id)) { ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['assets', i], message: `asset ${id} appears twice` }) }
    seen.add(id)
  })
})

export type RemoteSourceConfig = z.infer<typeof RemoteSourceConfigSchema>
export type McpSourceConfig = z.infer<typeof McpSourceConfigSchema>
export type McpContextConfig = McpSourceConfig['contexts'][number]
export type SourcesConfig = z.infer<typeof SourcesConfigSchema>

export const DEFAULT_SOURCES_PATH: string = 'src/server/sources.json'

// A missing file means no remote sources; an invalid one is reported and ignored rather than stopping the server.
export const loadSourcesConfig = (path: string = process.env.EVENTSGRAPH_SOURCES_FILE || DEFAULT_SOURCES_PATH): SourcesConfig => {

  if (!fs.existsSync(path)) { return { oracles: [], assets: [], views: {} } }

  try {
    const result = SourcesConfigSchema.safeParse(JSON.parse(fs.readFileSync(path, 'utf8')))
    if (result.success) { return result.data }
    logger.error({ path, issues: result.error.issues }, 'sources: invalid configuration, no remote sources loaded')
  } catch (err) {
    logger.error({ path, err }, 'sources: unreadable configuration, no remote sources loaded')
  }

  return { oracles: [], assets: [], views: {} }
}
