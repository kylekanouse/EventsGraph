import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { Transport } from '@modelcontextprotocol/sdk/shared/transport.js'
import { ResourceUpdatedNotificationSchema, Tool } from '@modelcontextprotocol/sdk/types.js'
import {
  CONTRACT_VERSION, EMPTY_PARAMS_SCHEMA, LinkV2, Manifest, ManifestContext, ManifestSchema, Message, MessageSchema, NodeV2,
  SnapshotMessage, checkParams, validateSnapshot,
} from '../../contract'
import IEventsGraphCollectionContext from '../domain/IEventsGraphCollectionContext'
import IEventsGraphCollectionContextRequest from '../domain/IEventsGraphCollectionContextRequest'
import IEventsGraphCollectionContextResponse from '../domain/IEventsGraphCollectionContextResponse'
import IUpdateGraphDataCallback from '../domain/IUpdateGraphDataCallback'
import { CloseFeed, FeedSend } from '../domain/IFeedContext'
import { logger } from '../lib/logger'
import { McpContextConfig, McpSourceConfig } from './config'
import { applyFieldPolicy } from './fieldPolicy'
import { diffGraphs, graphFromJson, isEmptyDelta, paramsFromInputSchema } from './mcpMapping'
import RemoteOracle from './RemoteOracle'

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

type Graph = { nodes: NodeV2[], links: LinkV2[] }

/**
 * McpOracle
 *
 * @description An oracle backed by an MCP server, over stdio or streamable HTTP. The anti-corruption layer for MCP:
 *              tools and resources become contexts, a tool's input schema becomes the context's params, answers are
 *              mapped to contract v2 and validated, and a subscribed resource becomes a feed of deltas.
 */

export default class McpOracle implements RemoteOracle {

  readonly config         : McpSourceConfig

  private _deps           : McpDeps

  private _client         : Client | undefined

  private _manifest       : Manifest | undefined

  private _refreshing     : Promise<boolean> | undefined

  private _watchers       : Map<string, Set<Watcher>>     = new Map()

  private _lastError      : string | undefined

  private _lastRefreshAt  : number                        = 0

  constructor(config: McpSourceConfig, deps: McpDeps = defaultDeps) {
    this.config = config
    this._deps  = deps
  }

  get lastError(): string | undefined { return this._lastError }

  get lastRefreshAt(): number { return this._lastRefreshAt }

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

  private _describe(context: McpContextConfig, tools: Map<string, Tool>, canSubscribe: boolean): ManifestContext | undefined {

    const leaveOut = (reason: string): undefined => {
      logger.warn({ oracle: this.config.id, context: context.id, reason }, 'mcp source: context left out')
      return undefined
    }

    const base = { id: context.id, contractVersion: '2' as const, encoding: context.encoding }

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

    this._lastRefreshAt = Date.now()

    try {
      const client = await this._connect()
      const tools = this.config.contexts.some((context) => context.tool !== undefined) ? await this._listTools(client) : new Map<string, Tool>()
      const canSubscribe = client.getServerCapabilities()?.resources?.subscribe === true
      const contexts = this.config.contexts
        .map((context) => this._describe(context, tools, canSubscribe))
        .filter((context): context is ManifestContext => context !== undefined)

      const server = client.getServerVersion()
      const checked = ManifestSchema.safeParse({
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

  private _context(id: string): { manifest: ManifestContext, config: McpContextConfig } | undefined {
    const manifest = this._manifest?.contexts.find((context) => context.id === id)
    const config = this.config.contexts.find((context) => context.id === id)
    return manifest && config ? { manifest, config } : undefined
  }

  private _parse(text: string): unknown {
    if (text.length > this.config.maxMessageBytes) { throw new Error(`answer larger than ${this.config.maxMessageBytes} bytes`) }
    return JSON.parse(text)
  }

  private async _read(context: McpContextConfig, params: Record<string, unknown>, signal?: AbortSignal): Promise<unknown> {

    const client = await this._connect()

    if (context.tool !== undefined) {
      const result = await client.callTool({ name: context.tool, arguments: params }, undefined, this._options(signal))
      const content = Array.isArray(result.content) ? result.content : []
      const text = content.find((item): item is { type: 'text', text: string } => item?.type === 'text')?.text
      if (result.isError) { throw new Error(`tool ${context.tool} failed: ${(text || 'no message').slice(0, 500)}`) }
      if (result.structuredContent !== undefined) { return this._parse(JSON.stringify(result.structuredContent)) }
      if (text === undefined) { throw new Error(`tool ${context.tool} answered with no text`) }
      return this._parse(text)
    }

    const result = await client.readResource({ uri: context.resource as string }, this._options(signal))
    const item = result.contents.find((entry) => 'text' in entry && typeof entry.text === 'string')
    if (!item || !('text' in item)) { throw new Error(`resource ${context.resource} has no text content`) }
    return this._parse(item.text as string)
  }

  private _snapshot(context: McpContextConfig, json: unknown): SnapshotMessage {
    const graph = graphFromJson(json, context.mapping)
    const checked = MessageSchema.safeParse({
      contractVersion: CONTRACT_VERSION, feed: this.config.id, seq: 0, type: 'snapshot',
      graph: { nodes: graph.nodes, links: graph.links },
      ...(graph.rootNodeId !== undefined ? { rootNodeId: graph.rootNodeId } : {}),
    })
    if (!checked.success) {
      throw new Error('answer outside the contract: ' + checked.error.issues.slice(0, 5).map((issue) => `${issue.path.join('.')} ${issue.message}`).join('; '))
    }
    const message = applyFieldPolicy(checked.data, this.config.fieldPolicy) as SnapshotMessage
    const invalid = validateSnapshot(message.graph)
    if (invalid) { throw new Error(invalid) }
    return message
  }

  private _message(type: 'complete'): Message
  private _message(type: 'error', code: string, text: string): Message
  private _message(type: 'complete' | 'error', code?: string, text?: string): Message {
    const envelope = { contractVersion: CONTRACT_VERSION, feed: this.config.id, seq: 0 }
    return type === 'complete' ? { ...envelope, type } : { ...envelope, type, code: code as string, message: text as string }
  }

  // One read at a time per feed: a change reported during a read causes one more read after it, not one per report.
  private async _watch(context: McpContextConfig, send: FeedSend): Promise<CloseFeed> {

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
      send(this._message('error', code, text))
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
          send(snapshot)
        } else {
          const delta = diffGraphs(previous, snapshot.graph)
          if (!isEmptyDelta(delta)) { send({ contractVersion: CONTRACT_VERSION, feed: this.config.id, seq: 0, type: 'delta', delta }) }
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

  getID(): string { return this.config.id }

  isAvailable(): boolean { return this._manifest !== undefined }

  refresh(): Promise<boolean> {
    if (!this._refreshing) { this._refreshing = this._refresh().finally(() => { this._refreshing = undefined }) }
    return this._refreshing
  }

  async close(): Promise<void> {
    const client = this._client
    this._lost('The source was closed')
    await client?.close().catch(() => {})
  }

  getManifest(): Manifest {
    return this._manifest || { contractVersion: CONTRACT_VERSION, oracle: { id: this.config.id, label: this.config.label || this.config.id }, contexts: [] }
  }

  getContextIDs(): string[] { return this.getManifest().contexts.map((context) => context.id) }

  getContexts(): IEventsGraphCollectionContext[] { return [] }

  findContextByID(): IEventsGraphCollectionContext | undefined { return undefined }

  async getData(_request: IEventsGraphCollectionContextRequest): Promise<IEventsGraphCollectionContextResponse> {
    throw new Error(`${this.config.id} speaks contract v2; open it as a feed`)
  }

  getDataStream(_request: IEventsGraphCollectionContextRequest, cb: IUpdateGraphDataCallback): void {
    cb(new Error(`${this.config.id} speaks contract v2; open it as a feed`))
  }

  // Parameters are checked against the tool's input schema here, so a browser cannot call a tool with anything else.
  async openFeed(request: IEventsGraphCollectionContextRequest, send: FeedSend): Promise<CloseFeed> {

    if (!this._manifest) { await this.refresh() }

    const context = this._context(request.context)
    if (!context) { throw new Error(`${this.config.id} has no context ${request.context}`) }

    const params = checkParams(context.manifest.params, request.params || {})
    if (!params.ok) { throw new Error(params.reason) }

    if (context.config.subscribe) { return this._watch(context.config, send) }

    const controller = new AbortController()
    send(this._snapshot(context.config, await this._read(context.config, params.params, controller.signal)))
    send(this._message('complete'))
    return (): void => controller.abort()
  }
}
