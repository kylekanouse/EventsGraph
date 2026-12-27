// A small shop's operations system: its services, a live stream of what happens to them, and a page to watch and break
// them on. It stands in for a system you already run, so it knows only its own terms.
//   GET  /                          the page
//   GET  /services                  { revision, services }
//   GET  /events                    text/event-stream; changes carry the revision they made
//   GET  /causes                    { causes: [{ service, impaired }], starting }
//   POST /services/{name}/restart   202, or 409 with a reason; a repeated Idempotency-Key gets its first answer
//   POST /services/{name}/crash     200, or 409 with a reason
// Run: node server.mjs [--port 8171]. SHOP_INCIDENTS=off stops things breaking by themselves.

import http from 'node:http'
import { readFileSync } from 'node:fs'
import { Fleet } from './fleet.mjs'
import { Incidents } from './incidents.mjs'

const argPort = process.argv.indexOf('--port')
const PORT = Number(argPort > 0 ? process.argv[argPort + 1] : 8171)
const HOST = '127.0.0.1'
const MAX_BODY = 1024
const TICK_MS = 100
const CALLS_MS = 500
const HEARTBEAT_MS = 15000

const ms = (name) => process.env[name] ? Number(process.env[name]) : undefined

const fleet = new Fleet([
  { name: 'web', team: 'shop', build: 41, needs: ['checkout', 'catalog'] },
  { name: 'checkout', team: 'shop', build: 18, needs: ['payments', 'stock'] },
  { name: 'catalog', team: 'shop', build: 77, needs: ['search', 'stock'] },
  { name: 'payments', team: 'money', build: 9, needs: ['ledger'] },
  { name: 'stock', team: 'supply', build: 30, needs: ['warehouse'] },
  { name: 'search', team: 'shop', build: 12, needs: [] },
  { name: 'ledger', team: 'money', build: 5, needs: [] },
  { name: 'warehouse', team: 'supply', build: 22, needs: [] },
], { startMs: ms('SHOP_START_MS') })
const incidents = process.env.SHOP_INCIDENTS === 'off' ? undefined : new Incidents({ firstMs: ms('SHOP_FIRST_MS'), nextMs: ms('SHOP_NEXT_MS') })
const page = readFileSync(new URL('./page.html', import.meta.url))

const watchers = new Set()
let events = 0

const publish = (list) => list.forEach((event) => {
  const frame = `id: ${++events}\ndata: ${JSON.stringify({ id: events, at: new Date().toISOString(), ...event })}\n\n`
  watchers.forEach((res) => res.write(frame))
})

setInterval(() => {
  const now = Date.now()
  publish(fleet.advance(now))
  incidents?.due({ now, watched: watchers.size > 0, healthy: fleet.healthy }).forEach((name) => publish(fleet.crash(name, 'out of memory').events))
}, TICK_MS)
setInterval(() => publish(fleet.observeCalls(Math.random)), CALLS_MS)
setInterval(() => watchers.forEach((res) => res.write(': still here\n\n')), HEARTBEAT_MS)

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

// Any page the person has open can send requests to this address, so only this server's own page may.
const ownRequest = (req) => {
  const { port } = server.address()
  const own = [`${HOST}:${port}`, `localhost:${port}`]
  return own.includes(req.headers.host) && (req.headers.origin === undefined || own.some((host) => req.headers.origin === `http://${host}`))
}

const smallBody = async (req) => {
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) { return false }
  }
  return true
}

const commands = {
  restart: (name, req) => ({ done: 202, ...fleet.restart(name, req.headers['idempotency-key'], Date.now()) }),
  crash: (name) => ({ done: 200, ...fleet.crash(name, 'stopped by hand') }),
}

const answer = async (req, res) => {
  if (!ownRequest(req)) { return json(res, 403, { reason: 'requests come from this server\'s own page or from programs on this computer' }) }
  if (!URL.canParse(req.url, `http://${HOST}`)) { return json(res, 400, { reason: 'no such address' }) }
  const path = new URL(req.url, `http://${HOST}`).pathname

  if (req.method === 'GET' && path === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': 'default-src \'none\'; connect-src \'self\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; frame-ancestors \'none\'' })
    return res.end(page)
  }
  if (req.method === 'GET' && path === '/services') { return json(res, 200, fleet.snapshot()) }
  if (req.method === 'GET' && path === '/causes') { return json(res, 200, fleet.causes()) }
  if (req.method === 'GET' && path === '/events') {
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
    res.write(': watching\n\n')
    watchers.add(res)
    return res.on('close', () => watchers.delete(res))
  }

  const [, name, verb] = path.match(/^\/services\/([a-z-]{1,40})\/(restart|crash)$/) ?? []
  if (req.method !== 'POST' || !name) { return json(res, 404, { reason: 'no such address' }) }
  if (!await smallBody(req)) { return json(res, 413, { reason: 'the request is too large' }) }
  if (!fleet.has(name)) { return json(res, 404, { reason: `no service ${name}` }) }
  const { ok, reason, done, events: changes } = commands[verb](name, req)
  publish(changes)
  json(res, ok ? done : 409, ok ? { ok } : { ok, reason })
}

const server = http.createServer((req, res) => {
  answer(req, res).catch((err) => {
    if (res.destroyed) { return }
    console.error(`A request failed: ${err.message}`)
    if (res.headersSent) { res.end() } else { json(res, 500, { reason: 'the request failed' }) }
  })
})

server.listen(PORT, HOST, () => console.log(`Shop operations listening on http://${HOST}:${server.address().port}`))
