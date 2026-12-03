import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { ResourceUpdatedNotificationSchema, Tool } from '@modelcontextprotocol/sdk/types.js'
import { search } from 'jmespath'
import { CONTRACT_VERSION, EMPTY_PARAMS_SCHEMA, Link, ManifestContext, Node, PayloadSchema, SnapshotPayload, validateSnapshot, SourceManifestSchema, SourceContext, SourceManifest, Intent, intentOf } from '../../contract'
import { logger } from '../platform/logger'
import { McpContextConfig, McpSourceConfig } from './config'
import { paramsFromInputSchema } from './mcpMapping'
import { diffGraphs, graphFromJson, isEmptyDelta } from '../../compose/translate/graph'
import { Close, OracleAdapter, PayloadSink, Subscriber } from './OracleAdapter'

const MAX_TOOL_PAGES: number = 20

export interface McpDeps {
  createTransport(config: McpSourceConfig, env: Record<string, string | undefined>): Transport
  env: Record<string, string | undefined>
}

export const createMcpTransport = (config: McpSourceConfig, env: Record<string, string | undefined>): Transport => {

  const transport = config.transport

  if (transport.type === 'http') {
    const token = transport.authTokenEnv ? env[transport.authTokenEnv] : undefined
    return new StreamableHTTPClientTransport(new URL(transport.url), {
      requestInit: token ? { headers: { Authorization: `Bearer ${token}` } } : undefined,
    })
  }

  const passed = Object.fromEntries(transport.passEnv.filter((name) => env[name] !== undefined).map((name) => [name, env[name] as string]))
  const stdio = new StdioClientTransport({
    command: transport.command,
    args: transport.args,
    cwd: transport.cwd,
    env: passed,
    stderr: 'pipe',
    // A tool's JSON arrives escaped inside a JSON-RPC message, so the message can be larger than the JSON.
    maxBufferSize: config.maxMessageBytes * 2,
  })
  // A piped stderr that nobody reads fills up and stalls the child.
  stdio.stderr?.on('data', (chunk: Buffer) => logger.info({ oracle: config.id, stderr: chunk.toString().slice(0, 2000).trimEnd() }, 'mcp source: stderr'))
  return stdio
}

const defaultDeps: McpDeps = { createTransport: createMcpTransport, env: process.env }

interface Watcher {
  update(): void
  lost(reason: string): void
}

type Graph = { nodes: Node[], links: Link[] }

/**
 * McpOracle
 *
 * @description An oracle backed by an MCP server, over stdio or streamable HTTP. The anti-corruption layer for MCP:
 *              tools and resources become contexts, a tool's input schema becomes the context's params, answers are
 *              mapped to the contract, and a subscribed resource becomes a feed of deltas between its snapshots.
 */

export default class McpOracle implements OracleAdapter {

  readonly id             : string

  readonly config         : McpSourceConfig

  private _deps           : McpDeps

  private _client         : Client | undefined

  private _manifest       : SourceManifest | undefined

  private _refreshing     : Promise<boolean> | undefined

  private _watchers       : Map<string, Set<Watcher>>     = new Map()

  private _lastError      : string | undefined


  constructor(config: McpSourceConfig, deps: McpDeps = defaultDeps) {
    this.id     = config.id
    this.config = config
    this._deps  = deps
  }

  get lastError(): string | undefined { return this._lastError }


  /**
   * ########################################################## PRIVATE
   */

  private _options(signal?: AbortSignal): { timeout: number, signal?: AbortSignal } {
    return { timeout: this.config.timeoutMs, signal }
  }

  private _lost(reason: string): void {
    this._client = undefined
    this._manifest = undefined
    const watchers = [...this._watchers.values()].flatMap((set) => [...set])
    this._watchers.clear()
    watchers.forEach((watcher) => watcher.lost(reason))
  }

  private async _connect(): Promise<Client> {

    if (this._client) { return this._client }

    const client = new Client({ name: 'eventsgraph', version: '1.0.0' }, { capabilities: {} })
    client.setNotificationHandler(ResourceUpdatedNotificationSchema, (notification) => {
      this._watchers.get(notification.params.uri)?.forEach((watcher) => watcher.update())
    })

    const transport = this._deps.createTransport(this.config, this._deps.env)
    try {
      await client.connect(transport, this._options())
    } catch (err) {
      await client.close().catch(() => {})
      throw err
    }

    client.onclose = (): void => {
      if (this._client !== client) { return }
      logger.warn({ oracle: this.config.id }, 'mcp source: connection closed')
      this._lost('The MCP server closed the connection')
    }

    this._client = client
    return client
  }

  private async _listTools(client: Client): Promise<Map<string, Tool>> {
    const tools = new Map<string, Tool>()
    let cursor: string | undefined
    for (let page = 0; page < MAX_TOOL_PAGES; page++) {
      const result = await client.listTools(cursor ? { cursor } : undefined, this._options())
      result.tools.forEach((tool) => tools.set(tool.name, tool))
      cursor = result.nextCursor
      if (!cursor) { break }
    }
    return tools
  }

  private _describe(context: McpContextConfig, tools: Map<string, Tool>, canSubscribe: boolean): SourceContext | undefined {

    const leaveOut = (reason: string): undefined => {
      logger.warn({ oracle: this.config.id, context: context.id, reason }, 'mcp source: context left out')
      return undefined
    }

    const base = {
      id: context.id,
      ...(context.fields ? { fields: context.fields } : {}),
      ...(context.kinds ? { kinds: context.kinds } : {}),
      ...(context.views?.length ? { views: context.views } : {}),
      ...(context.actions?.length ? { intents: context.actions.map(intentOf) } : {}),
    }

    if (context.tool !== undefined) {
      const tool = tools.get(context.tool)
      if (!tool) { return leaveOut(`the server has no tool ${context.tool}`) }
      const params = paramsFromInputSchema(tool.inputSchema)
      if (!params.ok) { return leaveOut(params.reason) }
      if (params.dropped.length) { logger.info({ oracle: this.config.id, context: context.id, dropped: params.dropped }, 'mcp source: optional tool parameters left off the form') }
      return { ...base, label: context.label || tool.title || tool.annotations?.title || tool.name, streamable: false, params: params.schema }
    }

    if (context.subscribe && !canSubscribe) { return leaveOut('the server does not support resource subscriptions') }
    return { ...base, label: context.label || (context.resource as string), streamable: context.subscribe, params: EMPTY_PARAMS_SCHEMA }
  }

  private async _refresh(): Promise<boolean> {


    try {
      const client = await this._connect()
      const tools = this.config.contexts.some((context) => context.tool !== undefined) ? await this._listTools(client) : new Map<string, Tool>()
      const canSubscribe = client.getServerCapabilities()?.resources?.subscribe === true
      const contexts = this.config.contexts
        .map((context) => this._describe(context, tools, canSubscribe))
        .filter((context): context is SourceContext => context !== undefined)

      const server = client.getServerVersion()
      const checked = SourceManifestSchema.safeParse({
        contractVersion: CONTRACT_VERSION,
        oracle: { id: this.config.id, label: this.config.label || server?.title || server?.name || this.config.id },
        contexts,
      })
      if (!checked.success) { throw new Error('manifest outside the contract: ' + checked.error.issues.map((issue) => issue.message).join('; ')) }

      this._manifest = checked.data
      this._lastError = undefined
      return true
    } catch (err) {
      this._manifest = undefined
      this._lastError = (err as Error).message
      logger.warn({ oracle: this.config.id, err: this._lastError }, 'mcp source: unavailable')
      return false
    }
  }

  private _parse(text: string): unknown {
    if (text.length > this.config.maxMessageBytes) { throw new Error(`answer larger than ${this.config.maxMessageBytes} bytes`) }
    return JSON.parse(text)
  }

  private async _callTool(name: string, args: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {
    const client = await this._connect()
    const result = await client.callTool({ name, arguments: args }, undefined, this._options(signal))
    const content = Array.isArray(result.content) ? result.content : []
    const text = content.find((item): item is { type: 'text', text: string } => item?.type === 'text')?.text
    if (result.isError) { throw new Error(`tool ${name} failed: ${(text || 'no message').slice(0, 500)}`) }
    if (result.structuredContent !== undefined) { return this._parse(JSON.stringify(result.structuredContent)) }
    if (text === undefined) { throw new Error(`tool ${name} answered with no text`) }
    return this._parse(text)
  }

  // Tool names and mappings come from the configuration only; the answer is checked by the intent broker.
  async run(context: ManifestContext, intent: Intent, target: Node | Link | undefined, params: Record<string, unknown>, subscriber?: Subscriber): Promise<unknown> {
    const config = this.config.contexts.find((candidate) => candidate.id === context.id)?.actionTools?.[intent.intent]
    if (!config) { throw new Error(`${this.id} has no tool for ${intent.intent}`) }
    const args = config.arguments ? search({ target: target ?? null, params }, config.arguments) : params
    if (!args || typeof args !== 'object' || Array.isArray(args)) { throw new Error(`the arguments for ${intent.intent} are not an object`) }
    const answer = await this._callTool(config.tool, args as Record<string, unknown>, subscriber?.signal)
    if (config.result?.details) { return { type: 'details', details: search(answer, config.result.details) } }
    if (config.result?.nodes) {
      const links = config.result.links ? search(answer, config.result.links) : undefined
      return { type: 'delta', delta: { upsertNodes: search(answer, config.result.nodes) ?? [], ...(links ? { upsertLinks: links } : {}) } }
    }
    return answer
  }

  private async _read(context: McpContextConfig, params: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {

    const client = await this._connect()

    if (context.tool !== undefined) { return this._callTool(context.tool, params, signal) }

    const result = await client.readResource({ uri: context.resource as string }, this._options(signal))
    const item = result.contents.find((entry) => 'text' in entry && typeof entry.text === 'string')
    if (!item || !('text' in item)) { throw new Error(`resource ${context.resource} has no text content`) }
    return this._parse(item.text as string)
  }

  // Successive snapshots of a resource are diffed into deltas, so the mapped graph is checked here, before diffing.
  private _snapshot(context: McpContextConfig, json: unknown): SnapshotPayload {
    const graph = graphFromJson(json, context.mapping)
    const checked = PayloadSchema.safeParse({
      type: 'snapshot',
      graph: { nodes: graph.nodes, links: graph.links },
      ...(graph.rootNodeId !== undefined ? { rootNodeId: graph.rootNodeId } : {}),
    })
    if (!checked.success) {
      throw new Error('answer outside the contract: ' + checked.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.')} ${issue.message}`).join('; '))
    }
    const snapshot = checked.data as SnapshotPayload
    const invalid = validateSnapshot(snapshot.graph)
    if (invalid) { throw new Error(invalid) }
    return snapshot
  }

  // One read at a time per feed: a change reported during a read causes one more read after it, not one per report.
  private async _watch(context: McpContextConfig, sink: PayloadSink): Promise<Close> {

    const uri = context.resource as string
    const client = await this._connect()

    let closed = false,
        previous: Graph | undefined,
        reading = false,
        again = false,
        lastReadAt = 0

    const stop = (): void => {
      if (closed) { return }
      closed = true
      const set = this._watchers.get(uri)
      set?.delete(watcher)
      if (set && set.size === 0) {
        this._watchers.delete(uri)
        if (this._client === client) {
          client.unsubscribeResource({ uri }, this._options()).catch((err) => logger.warn({ oracle: this.config.id, err: (err as Error).message }, 'mcp source: unsubscribe failed'))
        }
      }
    }

    const fail = (code: string, text: string): void => {
      if (closed) { return }
      stop()
      sink({ type: 'error', code, message: text })
    }

    const read = async (): Promise<void> => {
      if (closed) { return }
      if (reading) { again = true; return }
      reading = true
      try {
        const wait = lastReadAt + this.config.minReadIntervalMs - Date.now()
        if (wait > 0) { await new Promise((resolve) => setTimeout(resolve, wait)) }
        if (closed) { return }
        lastReadAt = Date.now()
        const snapshot = this._snapshot(context, await this._read(context, {}))
        if (closed) { return }
        if (!previous) {
          sink(snapshot)
        } else {
          const delta = diffGraphs(previous, snapshot.graph)
          if (!isEmptyDelta(delta)) { sink({ type: 'delta', delta }) }
        }
        previous = snapshot.graph
      } catch (err) {
        fail('source-error', (err as Error).message)
      } finally {
        reading = false
        if (again && !closed) { again = false; void read() }
      }
    }

    const watcher: Watcher = { update: () => { void read() }, lost: (reason) => fail('source-unavailable', reason) }

    let set = this._watchers.get(uri)
    const first = !set
    if (!set) { set = new Set(); this._watchers.set(uri, set) }
    set.add(watcher)

    try {
      if (first) { await client.subscribeResource({ uri }, this._options()) }
    } catch (err) {
      stop()
      throw err
    }

    await read()
    return stop
  }

  /**
   * ########################################################## PUBLIC
   */

  manifest(): SourceManifest | undefined { return this._manifest }

  refresh(): Promise<boolean> {
    if (!this._refreshing) { this._refreshing = this._refresh().finally(() => { this._refreshing = undefined }) }
    return this._refreshing
  }

  async close(): Promise<void> {
    const client = this._client
    this._lost('The source was closed')
    await client?.close().catch(() => {})
  }

  async open(context: ManifestContext, params: Record<string, unknown>, sink: PayloadSink): Promise<Close> {

    const config = this.config.contexts.find((candidate) => candidate.id === context.id)
    if (!config) { throw new Error(`${this.config.id} has no context ${context.id}`) }

    if (config.subscribe) { return this._watch(config, sink) }

    const controller = new AbortController()
    sink(this._snapshot(config, await this._read(config, params, controller.signal)))
    sink({ type: 'complete' })
    return (): void => controller.abort()
  }
}
