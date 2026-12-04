// A remote Events Graph source in one file with no dependencies. It speaks contract v9 over HTTP:
//   GET  /eventsgraph/v2/manifest
//   POST /eventsgraph/v2/contexts/{contextId}/query          (body: params JSON)   -> a snapshot message
//   GET  /eventsgraph/v2/contexts/{contextId}/feed?params=..   -> text/event-stream of messages
//   POST /eventsgraph/v2/contexts/topology/actions/{id}    (body: { target, params })  -> an action result
//        A write (acknowledge) answers a repeated Idempotency-Key with its first answer and does nothing again.
//   GET  /eventsgraph/v2/health
// Run: node server.mjs [--port 8070]. Set EXAMPLE_REMOTE_TOKEN to require "Authorization: Bearer <token>".

import http from 'node:http'
import { randomUUID } from 'node:crypto'

const argPort = process.argv.indexOf('--port')
const PORT = Number(argPort > 0 ? process.argv[argPort + 1] : process.env.PORT ?? 8070)
const HOST = process.env.HOST || '127.0.0.1'
const TOKEN = process.env.EXAMPLE_REMOTE_TOKEN
const HEARTBEAT_MS = 15000
const STATUSES = ['ok', 'ok', 'ok', 'degraded', 'down']

const VERSION = '9'

const manifest = {
  contractVersion: VERSION,
  oracle: { id: 'example-remote', label: 'Example remote source', description: 'A mock service mesh that changes while you watch' },
  contexts: [
    {
      id: 'topology',
      label: 'Service topology (live)',
      streamable: true,
      params: {
        type: 'object',
        properties: {
          services: { type: 'integer', title: 'Services', minimum: 3, maximum: 40, default: 8 },
          rate: { type: 'number', title: 'Messages per second', minimum: 0.2, maximum: 20, default: 2 },
        },
      },
      fields: {
        node: [
          { key: 'status', label: 'Status', role: 'health', health: { ok: 'ok', degraded: 'warning', down: 'critical' } },
          { key: 'weight', label: 'Weight', type: 'number', role: 'magnitude', show: 'primary', scale: 'sqrt', domain: [1, 10] },
          { key: 'owner', label: 'Owner', role: 'identifier' },
        ],
        activity: [{ key: 'latencyMs', label: 'Latency', type: 'number', unit: 'ms', role: 'primary' }],
      },
      kinds: {
        node: [{ kind: 'gateway', label: 'Gateway' }, { kind: 'database', label: 'Database' }, { kind: 'service', label: 'Service', plural: 'Services' }],
        link: [{ kind: 'calls', label: 'calls', inverseLabel: 'called by', closeness: 'close' }, { kind: 'reads', label: 'reads from', inverseLabel: 'read by', closeness: 'tight' }],
        activity: [{ kind: 'request', label: 'Request', outcome: 'ok' }, { kind: 'error', label: 'Error', outcome: 'error' }],
      },
      intents: [
        { intent: 'describe', label: 'Describe', on: 'service', effect: 'read', result: 'details' },
        { intent: 'expand', label: 'Show dependencies', description: 'Adds the service\'s downstream dependencies to the scene', on: 'service', effect: 'read', result: 'delta' },
        {
          intent: 'acknowledge', label: 'Acknowledge alerts', description: 'Marks the service\'s alerts as seen for a while', on: 'service', effect: 'write', result: 'message',
          params: { type: 'object', properties: { minutes: { type: 'integer', title: 'Minutes', minimum: 5, maximum: 240, default: 30 } } },
          confirm: 'Acknowledge the alerts on {label} for {params.minutes} minutes?',
        },
        // A placeholder: example.com is reserved for documentation, so the link goes nowhere real.
        { intent: 'dashboard', label: 'Open dashboard', on: 'service', effect: 'navigate', url: 'https://dashboards.example.com/services/{id}?owner={attrs.owner}' },
      ],
    },
    {
      id: 'inventory',
      label: 'Host inventory (one-shot)',
      streamable: false,
      params: {
        type: 'object',
        properties: { region: { type: 'string', title: 'Region', enum: ['north', 'south'], default: 'north' } },
      },
    },
  ],
}

const pick = (items) => items[Math.floor(Math.random() * items.length)]

const clamp = (value, min, max, fallback) => (typeof value === 'number' && Number.isFinite(value)) ? Math.min(max, Math.max(min, value)) : fallback

const topology = (count) => {
  const nodes = [{ id: 'gateway', label: 'Gateway', kind: 'gateway', attrs: { status: 'ok' } }, { id: 'db', label: 'Database', kind: 'database', attrs: { status: 'ok' } }]
  const links = []
  for (let i = 1; i <= count; i++) {
    const id = `svc-${i}`
    nodes.push({ id, label: `Service ${i}`, kind: 'service', attrs: { status: pick(STATUSES), weight: 1 + Math.floor(Math.random() * 10), owner: `team-${1 + (i % 3)}` } })
    links.push({ source: i <= 3 ? 'gateway' : `svc-${1 + Math.floor(Math.random() * Math.min(i - 1, 3))}`, target: id, kind: 'calls' })
    if (Math.random() < 0.4) { links.push({ source: id, target: 'db', kind: 'reads' }) }
  }
  return { nodes, links }
}

const inventory = (region) => ({
  nodes: Array.from({ length: 6 }, (_, i) => ({ id: `${region}-host-${i + 1}`, label: `${region} host ${i + 1}`, kind: 'host', group: region })),
  links: Array.from({ length: 5 }, (_, i) => ({ source: `${region}-host-1`, target: `${region}-host-${i + 2}`, kind: 'rack' })),
})

// Answers for the topology context's actions, keyed by action id.
let dependencies = 0
let acknowledgements = 0
const actions = {
  acknowledge: (node, params) => {
    const minutes = Math.round(clamp(params?.minutes, 5, 240, 30))
    return { type: 'message', text: `Acknowledged the alerts on ${node} for ${minutes} minutes (acknowledgement ${++acknowledgements}).` }
  },
  describe: (node) => ({
    type: 'details',
    details: {
      sections: [
        { title: 'Service', fields: [{ label: 'Uptime', value: Math.round(9000 + Math.random() * 999) / 100, unit: '%' }, { label: 'Replicas', value: 1 + Math.floor(Math.random() * 5) }] },
        { title: 'Recent deploys', table: { columns: ['When', 'Version'], rows: [['2 h ago', 'v1.4.2'], ['1 d ago', 'v1.4.1']] } },
        { title: 'Elsewhere', links: [{ title: 'Runbook', url: `https://runbooks.example.com/${encodeURIComponent(node)}` }] },
      ],
    },
  }),
  expand: (node) => {
    const added = [1, 2].map(() => `${node}-dep-${++dependencies}`)
    return {
      type: 'delta',
      at: new Date().toISOString(),
      delta: {
        upsertNodes: added.map((id) => ({ id, label: `Dependency ${id.split('-').pop()}`, kind: 'service', attrs: { status: 'ok', weight: 1, owner: 'team-deps' } })),
        upsertLinks: added.map((id) => ({ source: node, target: id, kind: 'calls' })),
      },
    }
  },
}

// A write's first answer per Idempotency-Key, so a retried request changes nothing twice.
const IDEMPOTENCY_KEYS = 1000
const answered = new Map()
const once = (key, run) => {
  if (key && answered.has(key)) { return answered.get(key) }
  const answer = run()
  if (key) {
    answered.set(key, answer)
    if (answered.size > IDEMPOTENCY_KEYS) { answered.delete(answered.keys().next().value) }
  }
  return answer
}

const authorised = (req) => !TOKEN || req.headers.authorization === `Bearer ${TOKEN}`

const json = (res, status, body) => {
  res.writeHead(status, { 'Content-Type': 'application/json' })
  res.end(JSON.stringify(body))
}

const readBody = (req, limit = 64 * 1024) => new Promise((resolve, reject) => {
  let size = 0, body = ''
  req.on('data', (chunk) => { size += chunk.length; if (size > limit) { reject(new Error('body too large')); req.destroy() } else { body += chunk } })
  req.on('end', () => resolve(body))
  req.on('error', reject)
})

// One feed per connection. A reconnect with Last-Event-ID continues the seq and starts again from a fresh snapshot.
const openFeed = (req, res, params) => {

  const feed = randomUUID()
  const services = Math.round(clamp(params.services, 3, 40, 8))
  const rate = clamp(params.rate, 0.2, 20, 2)
  const resumeFrom = Number(req.headers['last-event-id'])
  let seq = Number.isInteger(resumeFrom) && resumeFrom >= 0 ? resumeFrom : 0
  let next = services + 1

  const graph = topology(services)
  const nodes = new Map(graph.nodes.map((n) => [n.id, n]))
  let links = graph.links
  const added = []

  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' })

  const send = (type, body) => {
    seq += 1
    const message = { contractVersion: VERSION, feed, seq, type, ...body }
    res.write(`event: ${type}\nid: ${seq}\ndata: ${JSON.stringify(message)}\n\n`)
  }

  // A few recent requests ride on the snapshot so a new viewer's event log does not start empty.
  const now = Date.now()
  const backlog = links.filter((link) => link.kind === 'calls').slice(0, 10).map((link, i) => ({
    id: `${feed}:backlog-${i}`, at: new Date(now - (10 - i) * 1000).toISOString(), kind: 'request', source: link.source, target: link.target, attrs: { latencyMs: Math.round(Math.random() * 300) },
  }))
  send('snapshot', { graph: { nodes: [...nodes.values()], links }, at: new Date(now).toISOString(), activities: backlog })

  const step = () => {
    const services = [...nodes.values()].filter((n) => n.kind === 'service')
    const roll = Math.random()
    if (roll < 0.55 && links.length) {
      const link = pick(links)
      const latencyMs = Math.round(Math.random() * 300)
      // A slow request is still a request, but one that went wrong.
      send('activity', { activity: { id: `${feed}:${seq + 1}`, at: new Date().toISOString(), kind: 'request', source: link.source, target: link.target, magnitude: Math.round(Math.random() * 100) / 100, attrs: { latencyMs }, ...(latencyMs > 280 ? { outcome: 'warning' } : {}) } })
    } else if (roll < 0.65 && services.length) {
      send('activity', { activity: { id: `${feed}:${seq + 1}`, at: new Date().toISOString(), kind: 'error', node: pick(services).id } })
    } else if (roll < 0.8 && added.length < 10) {
      const id = `svc-${next++}`
      const node = { id, label: `Service ${next - 1}`, kind: 'service', attrs: { status: 'ok', weight: 2, owner: 'team-new' } }
      const link = { source: pick(services.filter((n) => !added.includes(n.id))).id, target: id, kind: 'calls' }
      nodes.set(id, node)
      links.push(link)
      added.push(id)
      send('delta', { delta: { upsertNodes: [node], upsertLinks: [link] }, at: new Date().toISOString() })
    } else if (roll < 0.9 && added.length) {
      const id = added.shift()
      nodes.delete(id)
      links = links.filter((l) => l.source !== id && l.target !== id)
      send('delta', { delta: { removeNodes: [id] }, at: new Date().toISOString() })
    } else if (services.length) {
      const node = pick(services)
      const updated = { ...node, attrs: { ...node.attrs, status: pick(STATUSES), weight: 1 + Math.floor(Math.random() * 10) } }
      nodes.set(node.id, updated)
      send('delta', { delta: { upsertNodes: [updated] }, at: new Date().toISOString() })
    }
  }

  const timer = setInterval(step, 1000 / rate)
  const heartbeat = setInterval(() => res.write(': ping\n\n'), HEARTBEAT_MS)

  req.on('close', () => {
    clearInterval(timer)
    clearInterval(heartbeat)
    console.log(`feed ${feed} closed by the client`)
  })
}

const server = http.createServer(async (req, res) => {

  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)

  if (url.pathname === '/eventsgraph/v2/health') { return json(res, 200, { ok: true }) }

  if (!authorised(req)) { return json(res, 401, { error: 'unauthorised' }) }

  if (req.method === 'GET' && url.pathname === '/eventsgraph/v2/manifest') { return json(res, 200, manifest) }

  const actionPath = url.pathname.match(/^\/eventsgraph\/v2\/contexts\/topology\/actions\/([^/]+)$/)
  if (actionPath && req.method === 'POST') {
    try {
      const { target, params } = JSON.parse((await readBody(req)) || '{}')
      const answer = Object.hasOwn(actions, actionPath[1]) ? actions[actionPath[1]] : undefined
      if (!answer) { return json(res, 404, { error: 'unknown action' }) }
      if (typeof target?.node !== 'string') { return json(res, 400, { error: 'a node target is required' }) }
      const key = actionPath[1] === 'acknowledge' ? req.headers['idempotency-key'] : undefined
      return json(res, 200, once(key, () => answer(target.node, params)))
    } catch {
      return json(res, 400, { error: 'invalid body' })
    }
  }

  const match = url.pathname.match(/^\/eventsgraph\/v2\/contexts\/([^/]+)\/(query|feed)$/)
  if (!match) { return json(res, 404, { error: 'not found' }) }

  const [, contextId, action] = match

  try {
    if (action === 'query' && req.method === 'POST') {
      const params = JSON.parse((await readBody(req)) || '{}')
      const graph = contextId === 'inventory' ? inventory(params.region === 'south' ? 'south' : 'north')
        : contextId === 'topology' ? topology(Math.round(clamp(params.services, 3, 40, 8))) : undefined
      if (!graph) { return json(res, 404, { error: 'unknown context' }) }
      return json(res, 200, { contractVersion: VERSION, feed: randomUUID(), seq: 1, type: 'snapshot', graph, at: new Date().toISOString() })
    }

    if (action === 'feed' && req.method === 'GET') {
      if (contextId !== 'topology') { return json(res, 404, { error: 'context does not stream' }) }
      return openFeed(req, res, JSON.parse(url.searchParams.get('params') || '{}'))
    }
  } catch {
    return json(res, 400, { error: 'invalid params' })
  }

  return json(res, 405, { error: 'method not allowed' })
})

server.listen(PORT, HOST, () => {
  const { port } = server.address()
  console.log(`listening on http://${HOST}:${port}`)
})
