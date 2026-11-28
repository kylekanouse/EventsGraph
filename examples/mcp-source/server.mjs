#!/usr/bin/env node
// An MCP server that Events Graph can use as a source. Runs over stdio by default, or over streamable HTTP with
// --http <port>. Logs go to stderr: on stdio, stdout carries the protocol.

import http from 'node:http'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { SubscribeRequestSchema, UnsubscribeRequestSchema } from '@modelcontextprotocol/sdk/types.js'

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name)
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback
}

const HTTP_PORT = arg('--http', undefined)
const TICK_MS = Number(arg('--tick', process.env.EXAMPLE_MCP_TICK_MS || 2000))
const RACKS_URI = 'inventory://racks'

const log = (...parts) => process.stderr.write(`[example-mcp] ${parts.join(' ')}\n`)

const pick = (list) => list[Math.floor(Math.random() * list.length)]

// get_topology answers in contract v2 directly, so Events Graph needs no mapping for it.
const topology = (services) => {
  const nodes = [
    { id: 'gateway', label: 'Gateway', kind: 'gateway', val: 40 },
    { id: 'db', label: 'Database', kind: 'database', val: 40 },
  ]
  const links = []
  for (let i = 1; i <= services; i++) {
    nodes.push({ id: `svc-${i}`, label: `Service ${i}`, kind: 'service', attrs: { status: 'ok' } })
    links.push({ source: 'gateway', target: `svc-${i}`, kind: 'calls' })
    if (i % 2 === 0) { links.push({ source: `svc-${i}`, target: 'db', kind: 'reads' }) }
  }
  return { type: 'snapshot', graph: { nodes, links } }
}

// list_hosts answers in its own shape; a source config maps it to nodes and links.
const hosts = (region) => {
  const list = [1, 2, 3, 4, 5].map((i) => ({ name: `${region}-host-${i}`, role: i === 1 ? 'switch' : 'server', load: (i * 17) % 100 }))
  return {
    region,
    hosts: list,
    cables: list.slice(1).map((host) => ({ from: list[0].name, to: host.name })),
  }
}

// The racks resource changes on a timer, and every subscriber is told when it does.
const racks = {
  racks: [{ id: 'rack-a', label: 'Rack A' }, { id: 'rack-b', label: 'Rack B' }],
  machines: [
    { name: 'm-1', rack: 'rack-a', status: 'up' },
    { name: 'm-2', rack: 'rack-a', status: 'up' },
    { name: 'm-3', rack: 'rack-b', status: 'up' },
  ],
}
let nextMachine = 4
const subscribers = new Set()

const changeRacks = () => {
  const roll = Math.random()
  if (roll < 0.4 || racks.machines.length < 3) {
    racks.machines.push({ name: `m-${nextMachine++}`, rack: pick(racks.racks).id, status: 'up' })
  } else if (roll < 0.7 && racks.machines.length > 3) {
    racks.machines.splice(Math.floor(Math.random() * racks.machines.length), 1)
  } else {
    const machine = pick(racks.machines)
    machine.status = machine.status === 'up' ? 'degraded' : 'up'
  }
  subscribers.forEach((server) => { server.server.sendResourceUpdated({ uri: RACKS_URI }).catch(() => subscribers.delete(server)) })
}

const json = (value) => ({ content: [{ type: 'text', text: JSON.stringify(value) }] })

const createServer = () => {

  const server = new McpServer(
    { name: 'example-mcp-source', version: '1.0.0' },
    { capabilities: { resources: { subscribe: true } } },
  )

  server.registerTool('get_topology', {
    title: 'Service topology',
    description: 'A gateway, a database and some services, as a contract v2 snapshot',
    inputSchema: { services: z.number().int().min(3).max(40).default(8).describe('Number of services') },
  }, async ({ services }) => {
    const snapshot = topology(services)
    return { ...json(snapshot), structuredContent: snapshot }
  })

  server.registerTool('list_hosts', {
    title: 'Hosts in a region',
    description: 'Hosts and the cables between them, in this server\'s own shape',
    inputSchema: { region: z.enum(['north', 'south']).describe('Region') },
  }, async ({ region }) => json(hosts(region)))

  server.registerResource('racks', RACKS_URI, {
    title: 'Racks',
    description: 'Racks and the machines in them; changes every few seconds',
    mimeType: 'application/json',
  }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(racks) }] }))

  server.server.setRequestHandler(SubscribeRequestSchema, async (request) => {
    if (request.params.uri !== RACKS_URI) { throw new Error(`no resource ${request.params.uri}`) }
    subscribers.add(server)
    log('subscribed', request.params.uri)
    return {}
  })

  server.server.setRequestHandler(UnsubscribeRequestSchema, async (request) => {
    subscribers.delete(server)
    log('unsubscribed', request.params.uri)
    return {}
  })

  server.server.onclose = () => { subscribers.delete(server) }

  return server
}

setInterval(changeRacks, TICK_MS).unref()

if (HTTP_PORT === undefined) {
  await createServer().connect(new StdioServerTransport())
  // The racks timer is unref'd, so the process ends when the client closes stdin.
  process.stdin.on('end', () => process.exit(0))
  log('ready on stdio')
} else {
  const sessions = new Map()

  const httpServer = http.createServer(async (req, res) => {
    if (!req.url?.startsWith('/mcp')) { res.writeHead(404).end(); return }
    const id = req.headers['mcp-session-id']
    let transport = typeof id === 'string' ? sessions.get(id) : undefined
    if (!transport) {
      if (id !== undefined || req.method !== 'POST') { res.writeHead(404).end(); return }
      transport = new StreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (sessionId) => { sessions.set(sessionId, transport) },
        onsessionclosed: (sessionId) => { sessions.delete(sessionId) },
      })
      transport.onclose = () => { if (transport.sessionId) { sessions.delete(transport.sessionId) } }
      await createServer().connect(transport)
    }
    await transport.handleRequest(req, res)
  })

  httpServer.listen(Number(HTTP_PORT), '127.0.0.1', () => {
    const { port } = httpServer.address()
    log(`listening on http://127.0.0.1:${port}/mcp`)
  })
}
