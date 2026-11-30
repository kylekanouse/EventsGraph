import http from 'http'
import { AddressInfo } from 'net'
import { randomUUID, timingSafeEqual } from 'crypto'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { logger } from '../platform/logger'
import SceneControl from './SceneControl'
import { registerTools } from './tools'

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

const createMcpServer = (control: SceneControl): McpServer => {
  const server = new McpServer({ name: 'eventsgraph-control', version: '1.0.0' })
  registerTools(server, control)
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
