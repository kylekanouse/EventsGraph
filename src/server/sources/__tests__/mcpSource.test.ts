import fs from 'fs'
import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawn, ChildProcess } from 'child_process'
import path from 'path'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { OpenFeedRequest, Payload, PayloadSchema } from '../../../contract'
import GraphState from '../../session/GraphState'
import McpOracle, { createMcpTransport } from '../McpOracle'
import OracleRegistry from '../OracleRegistry'
import { policyFor } from '..'
import { McpSourceConfigSchema, SourcesConfigSchema } from '../config'
import { paramsFromInputSchema } from '../mcpMapping'
import { diffGraphs, graphFromJson } from '../../../compose/translate/graph'

const EXAMPLE = path.resolve(__dirname, '../../../../examples/mcp-source/server.mjs')

// Feeds open through a registry, so params, contract and field policy are checked as in the running server.
const open = (oracle: McpOracle) => (request: OpenFeedRequest, sink: (p: Payload) => void): Promise<() => void> => {
  const registry = new OracleRegistry()
  registry.register(oracle, policyFor(oracle.config))
  return registry.open(request, sink)
}

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

const until = async (check: () => boolean, timeoutMs: number = 5000): Promise<void> => {
  const end = Date.now() + timeoutMs
  while (!check()) {
    if (Date.now() > end) { throw new Error('timed out') }
    await wait(25)
  }
}

const CONTEXTS = [
  { id: 'topology', tool: 'get_topology' },
  { id: 'hosts', tool: 'list_hosts', mapping: { nodes: 'hosts[].{id: name, label: name, kind: role, attrs: {load: load}}', links: 'cables[].{source: from, target: to}' } },
  { id: 'racks', resource: 'inventory://racks', subscribe: true, mapping: {
    nodes: '[racks[].{id: id, label: label, kind: `rack`}, machines[].{id: name, kind: `machine`, attrs: {status: status}}][]',
    links: 'machines[].{source: rack, target: name}',
  } },
  { id: 'missing', tool: 'no_such_tool' },
]

const stdioConfig = (extra: Record<string, unknown> = {}) => McpSourceConfigSchema.parse({
  id: 'example-mcp', adapter: 'mcp', label: 'Example MCP source',
  transport: { type: 'stdio', command: process.execPath, args: [EXAMPLE, '--tick', '150'] },
  contexts: CONTEXTS, fieldPolicy: { node: ['status', 'load'] }, minReadIntervalMs: 0, ...extra,
})

// Watches the example's stderr, where it logs subscriptions.
const watched = (stderr: string[]) => ({
  env: {},
  createTransport: (config: Parameters<typeof createMcpTransport>[0], env: Record<string, string | undefined>) => {
    const transport = createMcpTransport(config, env)
    ;(transport as StdioClientTransport).stderr?.on('data', (chunk: Buffer) => stderr.push(chunk.toString()))
    return transport
  },
})

describe('paramsFromInputSchema', () => {

  it('keeps the subset a form can show and ignores other keywords', () => {
    const result = paramsFromInputSchema({
      type: 'object', $schema: 'http://json-schema.org/draft-07/schema#', additionalProperties: false,
      properties: { services: { type: 'integer', minimum: 3, maximum: 40, default: 8, description: 'Number of services', format: 'x' } },
    })
    expect(result).toEqual({ ok: true, dropped: [], schema: { type: 'object', properties: { services: { type: 'integer', minimum: 3, maximum: 40, default: 8, description: 'Number of services' } } } })
  })

  it('leaves out an optional property it cannot express, and refuses a required one', () => {
    const nested = { type: 'object', properties: { inner: { type: 'string' } } }
    expect(paramsFromInputSchema({ type: 'object', properties: { a: { type: 'string' }, b: nested } }))
      .toMatchObject({ ok: true, dropped: ['b'], schema: { properties: { a: { type: 'string' } } } })
    expect(paramsFromInputSchema({ type: 'object', properties: { b: nested }, required: ['b'] }))
      .toEqual({ ok: false, reason: 'required parameter b cannot be expressed as a form field' })
    expect(paramsFromInputSchema({ type: 'array' }).ok).toBe(false)
  })
})

describe('graphFromJson and diffGraphs', () => {

  it('reads a snapshot, a bare graph, or a mapped answer without the nulls JMESPath leaves', () => {
    expect(graphFromJson({ type: 'snapshot', graph: { nodes: [{ id: 'a' }], links: [] }, rootNodeId: 'a' })).toEqual({ nodes: [{ id: 'a' }], links: [], rootNodeId: 'a' })
    expect(graphFromJson({ nodes: [{ id: 'a' }] })).toEqual({ nodes: [{ id: 'a' }], links: [] })
    expect(graphFromJson({ items: [{ n: 'a' }] }, { nodes: 'items[].{id: n, label: missing}' })).toEqual({ nodes: [{ id: 'a' }], links: [] })
    expect(() => graphFromJson({ items: 1 })).toThrow('no mapping')
    expect(() => graphFromJson({ items: 1 }, { nodes: 'items' })).toThrow('did not give a list of nodes')
  })

  it('turns two graphs into the delta between them', () => {
    const before = { nodes: [{ id: 'a' }, { id: 'b' }, { id: 'c', label: 'C' }], links: [{ source: 'a', target: 'b' }, { source: 'a', target: 'c' }] }
    const after = { nodes: [{ id: 'a' }, { id: 'c', label: 'C2' }, { id: 'd' }], links: [{ source: 'a', target: 'c' }, { source: 'c', target: 'd' }] }
    expect(diffGraphs(before, after)).toEqual({
      removeNodes: ['b'],
      upsertNodes: [{ id: 'c', label: 'C2' }, { id: 'd' }],
      removeLinks: [{ source: 'a', target: 'b' }],
      upsertLinks: [{ source: 'c', target: 'd' }],
    })
    expect(diffGraphs(after, after)).toEqual({})
  })
})

describe('MCP source config', () => {

  it('accepts both adapters in one file and refuses an invalid MCP context', () => {
    expect(SourcesConfigSchema.safeParse({ oracles: [
      { id: 'r', adapter: 'http-sse', baseUrl: 'http://127.0.0.1:8070' },
      { id: 'm', adapter: 'mcp', transport: { type: 'stdio', command: 'node' }, contexts: [{ id: 'c', tool: 't' }] },
    ] }).success).toBe(true)
    const bad = (context: Record<string, unknown>) => McpSourceConfigSchema.safeParse({ id: 'm', adapter: 'mcp', transport: { type: 'stdio', command: 'node' }, contexts: [context] }).success
    expect(bad({ id: 'c', tool: 't', resource: 'r://x' })).toBe(false)
    expect(bad({ id: 'c', tool: 't', subscribe: true })).toBe(false)
    expect(bad({ id: 'c', tool: 't', mapping: { nodes: 'items[' } })).toBe(false)
  })

  it('accepts the shipped example, whose MCP contexts declare what their fields and kinds mean', () => {
    const example = SourcesConfigSchema.parse(JSON.parse(fs.readFileSync(path.join(__dirname, '../../sources.example.json'), 'utf8')))
    const mcp = example.oracles.find((o) => o.adapter === 'mcp')
    expect(mcp?.adapter === 'mcp' && mcp.contexts.find((c) => c.id === 'racks')?.fields?.node).toEqual([
      { key: 'status', label: 'Status', role: 'health', health: { up: 'ok', degraded: 'warning', down: 'critical' } },
    ])
    const bad = McpSourceConfigSchema.safeParse({ id: 'm', adapter: 'mcp', transport: { type: 'stdio', command: 'node' }, contexts: [{ id: 'c', tool: 't', fields: { node: ['a', 'a'] } }] })
    expect(bad.success).toBe(false)
  })
})

describe('McpOracle over stdio, against the example MCP server', () => {

  let oracle: McpOracle
  const stderr: string[] = []

  beforeAll(async () => {
    oracle = new McpOracle(stdioConfig(), watched(stderr))
    expect(await oracle.refresh()).toBe(true)
  })

  afterAll(async () => { await oracle?.close() })

  it('describes tools and resources as contexts, with params from the input schema, and leaves out a missing tool', () => {
    const manifest = oracle.manifest()!
    expect(manifest.oracle).toEqual({ id: 'example-mcp', label: 'Example MCP source' })
    expect(manifest.contexts.map((c) => [c.id, c.label, c.streamable])).toEqual([
      ['topology', 'Service topology', false], ['hosts', 'Hosts in a region', false], ['racks', 'inventory://racks', true],
    ])
    expect(manifest.contexts[0].params.properties.services).toMatchObject({ type: 'integer', minimum: 3, maximum: 40, default: 8 })
    expect(manifest.contexts[1].params.required).toEqual(['region'])
  })

  it('serves an MCP context\'s own views, and the operator\'s overlay over them', async () => {
    const contexts = CONTEXTS.map((c) => c.id === 'hosts' ? { ...c, fields: { node: [{ key: 'load', label: 'Load', role: 'magnitude' }] }, views: [{ id: 'busy', label: 'Busy hosts', space: { system: 'cartesian' } }] } : c)
    const viewed = new McpOracle(stdioConfig({ contexts }))
    try {
      expect(await viewed.refresh()).toBe(true)
      const registry = new OracleRegistry({ overlays: { 'example-mcp/hosts': { views: [{ id: 'quiet', label: 'Quiet hosts', space: { system: 'cartesian' } }] } }, assets: [] })
      registry.register(viewed, policyFor(viewed.config))
      const hosts = registry.listManifests()[0].contexts.find((c) => c.id === 'hosts')
      expect(hosts?.views?.map((v) => v.id)).toEqual(['busy', 'quiet'])
    } finally {
      await viewed.close()
    }
  })

  it('turns a tool that answers in the contract into a snapshot and completion, with no mapping', async () => {
    const messages: Payload[] = []
    await open(oracle)({ oracle: 'example-mcp', context: 'topology', params: { services: 4 } }, (m) => messages.push(m))
    expect(messages.map((m) => m.type)).toEqual(['snapshot', 'complete'])
    const snapshot = messages[0]
    expect(snapshot.type === 'snapshot' && snapshot.graph.nodes.length).toBe(6)
  })

  it('maps a tool\'s own JSON through the configured mapping, keeping only allowed attrs', async () => {
    const messages: Payload[] = []
    await open(oracle)({ oracle: 'example-mcp', context: 'hosts', params: { region: 'south' } }, (m) => messages.push(m))
    const snapshot = messages[0]
    expect(PayloadSchema.safeParse(snapshot).success).toBe(true)
    if (snapshot.type !== 'snapshot') { throw new Error('not a snapshot') }
    expect(snapshot.graph.nodes[0]).toEqual({ id: 'south-host-1', label: 'south-host-1', kind: 'switch', attrs: { load: 17 } })
    expect(snapshot.graph.links).toHaveLength(4)
  })

  it('refuses params outside the tool\'s schema before calling it', async () => {
    await expect(open(oracle)({ oracle: 'example-mcp', context: 'topology', params: { services: 99 } }, () => {}))
      .rejects.toThrow('services is above 40')
    await expect(open(oracle)({ oracle: 'example-mcp', context: 'hosts', params: {} }, () => {}))
      .rejects.toThrow('region is required')
  })

  it('turns a subscribed resource into a snapshot and then deltas the graph accepts, and unsubscribes on close', async () => {
    const messages: Payload[] = []
    const close = await open(oracle)({ oracle: 'example-mcp', context: 'racks', params: {} }, (m) => messages.push(m))
    await until(() => messages.filter((m) => m.type === 'delta').length >= 4)
    close()

    const graph = new GraphState()
    messages.forEach((m) => {
      expect(PayloadSchema.safeParse(m).success).toBe(true)
      if (m.type === 'snapshot') { expect(graph.applySnapshot(m.graph)).toEqual({ ok: true }) }
      if (m.type === 'delta') { expect(graph.applyDelta(m.delta)).toEqual({ ok: true }) }
    })
    expect(messages[0].type).toBe('snapshot')
    expect(graph.nodeCount).toBeGreaterThanOrEqual(5)

    await until(() => stderr.join('').includes('unsubscribed inventory://racks'))
    const count = messages.length
    await wait(500)
    expect(messages.length).toBe(count)
  })

  it('shares one subscription between two feeds of the same resource', async () => {
    const before = stderr.join('').split('subscribed inventory://racks').length
    const a: Payload[] = [], b: Payload[] = []
    const closeA = await open(oracle)({ oracle: 'example-mcp', context: 'racks', params: {} }, (m) => a.push(m))
    const closeB = await open(oracle)({ oracle: 'example-mcp', context: 'racks', params: {} }, (m) => b.push(m))
    await until(() => a.length >= 3 && b.length >= 3)
    closeA()
    const countB = b.length
    await until(() => b.length > countB + 1)
    closeB()
    // One "subscribed" and one "unsubscribed" line: split gives two more parts.
    await until(() => stderr.join('').split('subscribed inventory://racks').length === before + 2)
  })
})

describe('McpOracle when the server is missing or goes away', () => {

  it('reports a server that does not start instead of throwing', async () => {
    const oracle = new McpOracle(stdioConfig({ id: 'broken', transport: { type: 'stdio', command: process.execPath, args: ['-e', 'process.exit(1)'] }, timeoutMs: 2000 }))
    expect(await oracle.refresh()).toBe(false)
    expect(oracle.manifest()).toBeUndefined()
    expect(oracle.lastError).toBeTruthy()
  })

  it('fails an open feed and becomes unavailable when the server exits', async () => {
    let transport: StdioClientTransport | undefined
    const oracle = new McpOracle(stdioConfig({ id: 'dies' }), {
      env: {},
      createTransport: (config, env) => { transport = createMcpTransport(config, env) as StdioClientTransport; return transport },
    })
    const messages: Payload[] = []
    await open(oracle)({ oracle: 'dies', context: 'racks', params: {} }, (m) => messages.push(m))
    await until(() => messages.length >= 1)
    process.kill(transport!.pid as number)
    await until(() => messages.some((m) => m.type === 'error'))
    const error = messages.find((m) => m.type === 'error')
    expect(error?.type === 'error' && error.code).toBe('source-unavailable')
    expect(oracle.manifest()).toBeUndefined()
  })
})

describe('McpOracle over streamable HTTP', () => {

  let child: ChildProcess
  let url: string
  let oracle: McpOracle

  beforeAll(async () => {
    const logs: string[] = []
    child = spawn(process.execPath, [EXAMPLE, '--http', '0', '--tick', '150'], { stdio: ['ignore', 'ignore', 'pipe'] })
    child.stderr!.on('data', (chunk: Buffer) => logs.push(chunk.toString()))
    await until(() => logs.some((line) => line.includes('listening on')))
    url = (logs.join('').match(/listening on (\S+)/) as RegExpMatchArray)[1]
    oracle = new McpOracle(McpSourceConfigSchema.parse({
      id: 'example-mcp-http', adapter: 'mcp', transport: { type: 'http', url }, contexts: CONTEXTS.slice(0, 3), minReadIntervalMs: 0,
    }))
  })

  afterAll(async () => {
    await oracle?.close()
    child?.kill()
  })

  it('reads the manifest, answers a tool, and streams a subscribed resource', async () => {
    expect(await oracle.refresh()).toBe(true)
    expect(oracle.manifest()?.contexts.map((c) => c.id)).toEqual(['topology', 'hosts', 'racks'])
    expect(oracle.manifest()?.oracle.label).toBe('example-mcp-source')

    const query: Payload[] = []
    await open(oracle)({ oracle: 'example-mcp-http', context: 'topology', params: {} }, (m) => query.push(m))
    expect(query.map((m) => m.type)).toEqual(['snapshot', 'complete'])

    const feed: Payload[] = []
    const close = await open(oracle)({ oracle: 'example-mcp-http', context: 'racks', params: {} }, (m) => feed.push(m))
    await until(() => feed.filter((m) => m.type === 'delta').length >= 2)
    close()
    expect(feed[0].type).toBe('snapshot')
  }, 10000)
})

describe('McpOracle actions, against the example MCP server', () => {

  let oracle: McpOracle

  const params = { type: 'object', properties: { region: { type: 'string', enum: ['north', 'south'], default: 'south' } } }

  beforeAll(async () => {
    oracle = new McpOracle(stdioConfig({
      contexts: [{
        ...CONTEXTS[1],
        actions: [
          { id: 'describe', label: 'Region', target: 'node', effect: 'read', result: 'details' },
          { id: 'neighbours', label: 'Other region', target: 'node', effect: 'read', result: 'delta', params },
        ],
        actionTools: {
          describe: { tool: 'list_hosts', arguments: '{region: `north`}', result: { details: '{sections: [{title: region, table: {columns: [`host`, `load`], rows: hosts[].[name, load]}}]}' } },
          neighbours: { tool: 'list_hosts', arguments: '{region: params.region}', result: { nodes: 'hosts[].{id: name, kind: role}', links: 'cables[].{source: from, target: to}' } },
        },
      }],
    }))
    expect(await oracle.refresh()).toBe(true)
  })

  afterAll(async () => { await oracle?.close() })

  it('declares the configured actions as intents and maps tool answers to details and deltas', async () => {
    const context = oracle.manifest()?.contexts.find((c) => c.id === 'hosts')
    expect(context?.intents?.map((i) => i.intent)).toEqual(['describe', 'neighbours'])
    const details = await oracle.run(context as never, context?.intents?.[0] as never, { id: 'north-host-1' }, {}) as { type: string, details: { sections: Array<{ title: string, table: { rows: unknown[][] } }> } }
    expect(details.type).toBe('details')
    expect(details.details.sections[0].title).toBe('north')
    expect(details.details.sections[0].table.rows[0]).toEqual(['north-host-1', 17])
    const delta = await oracle.run(context as never, context?.intents?.[1] as never, { id: 'north-host-1' }, { region: 'south' }) as { delta: { upsertNodes: Array<{ id: string }>, upsertLinks: unknown[] } }
    expect(delta.delta.upsertNodes.map((n) => n.id)).toContain('south-host-2')
    expect(delta.delta.upsertLinks).toHaveLength(4)
  })

  it('refuses a config whose server-side action has no tool', () => {
    expect(McpSourceConfigSchema.safeParse({ id: 'm', adapter: 'mcp', transport: { type: 'stdio', command: 'node' }, contexts: [{ id: 'c', tool: 't', actions: [{ id: 'x', label: 'X', target: 'node', effect: 'read', result: 'message' }] }] }).success).toBe(false)
  })
})

