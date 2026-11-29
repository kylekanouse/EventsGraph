import http from 'http'
import { AddressInfo } from 'net'
import { randomUUID, timingSafeEqual } from 'crypto'
// The SDK's tool types name zod/v3; plain 'zod' resolves to other declarations under this tsconfig.
import { z } from 'zod/v3'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { logger } from '../platform/logger'
import SceneControl from './SceneControl'

export interface ControlServerOptions {
  control: SceneControl
  port: number
  token?: string
  idleSessionMs?: number
}

export interface ControlServer {
  url: string
  close(): Promise<void>
}

const HOST: string = '127.0.0.1'

const MAX_SESSIONS: number = 16

// Clients that disconnect without ending their session would otherwise hold a slot for good.
const IDLE_SESSION_MS: number = 10 * 60 * 1000

// When every slot is taken, the least recently used session gives way if it has been quiet this long.
const EVICTABLE_AFTER_MS: number = 30 * 1000

const result = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] })

const session = z.string().max(100).optional().describe('Session id from list_sessions; may be left out when only one viewer allows agent control')

const createMcpServer = (control: SceneControl): McpServer => {

  const server = new McpServer({ name: 'eventsgraph-control', version: '1.0.0' })

  server.registerTool('list_sessions', {
    title: 'List sessions',
    description: 'Viewers who have allowed agent control, with the feeds each has open',
  }, async () => result(control.listSessions()))

  server.registerTool('list_oracles', {
    title: 'List oracles',
    description: 'Data sources and their contexts, with each context\'s parameters',
  }, async () => result(await control.listOracles()))

  server.registerTool('open_feed', {
    title: 'Open a feed',
    description: 'Loads a context into a viewer\'s scene, as if the viewer had requested it in the HUD',
    inputSchema: {
      oracle: z.string().max(100).describe('Oracle id from list_oracles'),
      context: z.string().max(100).describe('Context id from list_oracles'),
      params: z.record(z.unknown()).optional().describe('Parameters, per the context\'s params schema'),
      session,
    },
  }, async (input) => result(await control.openFeed(input)))

  server.registerTool('close_feed', {
    title: 'Close feeds',
    description: 'Stops every feed a viewer has open; the scene keeps what it shows',
    inputSchema: { session },
  }, async (input) => result(control.closeFeeds(input)))

  server.registerTool('focus_node', {
    title: 'Focus a node',
    description: 'Focuses a node in the viewer\'s scene and moves the camera to it',
    inputSchema: { node: z.string().max(256).describe('Node id, or its exact label'), session },
  }, async (input) => result(await control.focusNode(input)))

  server.registerTool('filter_kinds', {
    title: 'Filter by kind',
    description: 'Shows only nodes of the given kinds; leave kinds out to show every node again',
    inputSchema: { kinds: z.array(z.string().max(256)).max(100).optional().describe('Kinds to show'), session },
  }, async (input) => result(await control.filterKinds(input)))

  server.registerTool('describe_scene', {
    title: 'Describe the scene',
    description: 'Node and link counts, counts by kind, the focused node and the filter, and a list of nodes',
    inputSchema: {
      kind: z.string().max(256).optional().describe('List only nodes of this kind'),
      limit: z.number().int().min(0).max(500).default(50).describe('How many nodes to list'),
      session,
    },
  }, async (input) => result(await control.describeScene(input)))

  server.registerTool('run_action', {
    title: 'Run a read action',
    description: 'Runs an action a context declares (list_oracles shows them) on a node, a link or the scene, and returns its answer. Only reads the operator allows run; a delta answer is applied to the viewer\'s scene',
    inputSchema: {
      action: z.string().max(100).describe('Action id from the context\'s actions'),
      node: z.string().max(256).optional().describe('Node id, for a node action'),
      link: z.object({ source: z.string().max(256), target: z.string().max(256) }).optional().describe('Link ends, for a link action'),
      params: z.record(z.unknown()).optional().describe('Parameters, per the action\'s params schema'),
      feed: z.string().max(256).optional().describe('Feed id, when the session has several open'),
      session,
    },
  }, async (input) => result(await control.runAction(input)))

  server.registerTool('query_world', {
    title: 'Query the world',
    description: 'Lists the entities a viewer\'s feed holds (the shared world and their own overlay), by type and property values',
    inputSchema: {
      type: z.string().max(100).optional().describe('An ontology type, the nodes\' kind'),
      where: z.record(z.union([z.string().max(200), z.number(), z.boolean()])).optional().describe('Property values every entity must have'),
      limit: z.number().int().min(0).max(500).default(50).describe('How many entities to list'),
      feed: z.string().max(256).optional().describe('Feed id, when the session has several open'),
      session,
    },
  }, async (input) => result(control.queryWorld(input)))

  server.registerTool('run_intent', {
    title: 'Run a read intent',
    description: 'Runs a read intent (such as Nearby) on an entity: on every source that can, or the one that holds it. Answers with each source\'s outcome, naming any that failed; what they find joins the viewer\'s overlay. Only reads the operator allows run',
    inputSchema: {
      intent: z.string().max(100).describe('Intent id, from the context\'s actions'),
      node: z.string().max(256).describe('Entity id'),
      params: z.record(z.unknown()).optional().describe('Parameters, per the intent\'s params schema'),
      feed: z.string().max(256).optional().describe('Feed id, when the session has several open'),
      session,
    },
  }, async (input) => result(await control.runIntent(input)))

  return server
}

const sameToken = (header: string | undefined, token: string): boolean => {
  const given = Buffer.from(header || ''), expected = Buffer.from(`Bearer ${token}`)
  return given.length === expected.length && timingSafeEqual(given, expected)
}

/**
 * startControlServer
 *
 * @description An MCP server over streamable HTTP through which an agent drives the scenes of viewers who allowed
 *              it. It listens on loopback only and refuses requests a browser page makes.
 */

export const startControlServer = (options: ControlServerOptions): Promise<ControlServer> => new Promise((resolve, reject) => {

  const transports = new Map<string, StreamableHTTPServerTransport>()
  const lastSeen = new Map<string, number>()
  const idleMs = options.idleSessionMs ?? IDLE_SESSION_MS

  const forget = (sessionId: string): void => { transports.delete(sessionId); lastSeen.delete(sessionId) }

  const close = (sessionId: string): void => {
    const transport = transports.get(sessionId)
    forget(sessionId)
    void transport?.close().catch(() => {})
  }

  const closeIdle = (now: number): void => {
    lastSeen.forEach((seen, sessionId) => { if (now - seen >= idleMs) { close(sessionId) } })
  }

  const evictOne = (now: number): void => {
    const [oldest] = [...lastSeen.entries()].sort((a, b) => a[1] - b[1])
    if (oldest && now - oldest[1] >= Math.min(EVICTABLE_AFTER_MS, idleMs)) { close(oldest[0]) }
  }

  const sweep = setInterval(() => closeIdle(Date.now()), Math.min(idleMs, 60000))
  sweep.unref()
  let allowedHosts: string[] = []

  const httpServer = http.createServer(async (req, res) => {

    if (!req.url?.startsWith('/mcp')) { res.writeHead(404).end(); return }
    // MCP clients send no Origin; a page in a browser always does.
    if (req.headers.origin !== undefined) { res.writeHead(403).end(); return }
    if (options.token && !sameToken(req.headers.authorization, options.token)) { res.writeHead(401).end(); return }

    const id = req.headers['mcp-session-id']
    let transport = typeof id === 'string' ? transports.get(id) : undefined

    if (!transport) {
      if (id !== undefined || req.method !== 'POST') { res.writeHead(404).end(); return }
      if (transports.size >= MAX_SESSIONS) { evictOne(Date.now()) }
      if (transports.size >= MAX_SESSIONS) { res.writeHead(503).end(); return }
      const created: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        enableDnsRebindingProtection: true,
        allowedHosts,
        onsessioninitialized: (sessionId) => { transports.set(sessionId, created); lastSeen.set(sessionId, Date.now()) },
        onsessionclosed: (sessionId) => { forget(sessionId) },
      })
      created.onclose = (): void => { if (created.sessionId) { forget(created.sessionId) } }
      await createMcpServer(options.control).connect(created)
      transport = created
    }

    if (transport.sessionId) { lastSeen.set(transport.sessionId, Date.now()) }

    try {
      await transport.handleRequest(req, res)
    } catch (err) {
      logger.error({ err }, 'agent control: request failed')
      if (!res.headersSent) { res.writeHead(500).end() }
    }
  })

  httpServer.once('error', reject)
  httpServer.listen(options.port, HOST, () => {
    const { port } = httpServer.address() as AddressInfo
    allowedHosts = [`${HOST}:${port}`, `localhost:${port}`]
    const url = `http://${HOST}:${port}/mcp`
    logger.info({ url }, 'agent control: listening')
    resolve({
      url,
      close: async (): Promise<void> => {
        clearInterval(sweep)
        await Promise.all([...transports.values()].map((transport) => transport.close().catch(() => {})))
        await new Promise<void>((done) => httpServer.close(() => done()))
      },
    })
  })
})
