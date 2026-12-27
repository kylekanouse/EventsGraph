// The oracle for the shop's operations system: Events Graph asks it in the source protocol, and it asks the shop in the
// shop's own API. translate.mjs says what the words mean; this file only carries them.
//   GET  /eventsgraph/v2/manifest
//   GET  /eventsgraph/v2/contexts/services/feed                text/event-stream
//   POST /eventsgraph/v2/contexts/services/actions/{intent}    { target, params } -> an answer
//   GET  /eventsgraph/v2/health
// Run: node server.mjs [--port 8172]. SHOP_URL is the shop's address. SHOP_ORACLE_TOKEN, when set, is the bearer token
// every request but health must carry.

import http from 'node:http'
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { CONTEXT, VERSION, manifest, toCause, toDetails, toMessages, toRestartAnswer, toSnapshot } from './translate.mjs'

const argPort = process.argv.indexOf('--port')
const PORT = Number(argPort > 0 ? process.argv[argPort + 1] : 8172)
const HOST = '127.0.0.1'
const SHOP = process.env.SHOP_URL || 'http://127.0.0.1:8171'
const TOKEN = process.env.SHOP_ORACLE_TOKEN
const BASE = '/eventsgraph/v2'
const MAX_BODY = 16 * 1024
const SHOP_TIMEOUT_MS = 5000
const HEARTBEAT_MS = 15000

const shop = async (address, init = {}) => fetch(`${SHOP}${address}`, { signal: AbortSignal.timeout(SHOP_TIMEOUT_MS), ...init })

const read = async (address) => {
  const answer = await shop(address)
  if (!answer.ok) { throw new Error(`the shop answered ${answer.status}`) }
  return answer.json()
}

const intents = {
  describe: async ({ node }) => toDetails(await read('/services'), node),
  cause: async () => toCause(await read('/causes')),
  // The key goes on to the shop, which is where a repeat has to be stopped. Only a refusal the shop itself gave is
  // reported as one: any other failure is an error, since the request may have arrived.
  'restart-service': async ({ node }, key) => {
    if (typeof node !== 'string') { return undefined }
    const answer = await shop(`/services/${encodeURIComponent(node)}/restart`, { method: 'POST', headers: key ? { 'Idempotency-Key': key } : {} })
    if (answer.status === 202) { return toRestartAnswer(node, { accepted: true }) }
    if (answer.status === 409 || answer.status === 404) { return toRestartAnswer(node, { accepted: false, reason: (await answer.json()).reason }) }
    throw new Error(`the shop answered ${answer.status}`)
  },
}

async function* eventsFrom(body) {
  let text = ''
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    text += chunk
    const frames = text.split('\n\n')
    text = frames.pop()
    for (const frame of frames) {
      const data = frame.split('\n').find((line) => line.startsWith('data: '))
      if (data) { yield JSON.parse(data.slice(6)) }
    }
  }
}

// The events are opened before the services are read, so a change between the two is never missed; the revision then
// says which events the snapshot already holds. When either side goes, so does the other.
const openFeed = async (req, res) => {
  const gone = new AbortController()
  res.on('close', () => gone.abort())
  const events = await fetch(`${SHOP}/events`, { signal: gone.signal })
  if (!events.ok) { throw new Error(`the shop answered ${events.status}`) }
  const services = await read('/services')

  const feed = randomUUID(), resumed = Number(req.headers['last-event-id'])
  let seq = Number.isInteger(resumed) && resumed >= 0 ? resumed : 0
  const send = (message) => {
    seq++
    res.write(`event: ${message.type}\nid: ${seq}\ndata: ${JSON.stringify({ contractVersion: VERSION, feed, seq, ...message })}\n\n`)
  }

  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' })
  const heartbeat = setInterval(() => res.write(': still here\n\n'), HEARTBEAT_MS)
  try {
    send(toSnapshot(services, new Date().toISOString()))
    for await (const event of eventsFrom(events.body)) { toMessages(event, services.revision).forEach(send) }
  } finally {
    clearInterval(heartbeat)
    res.end()
  }
}

const json = (res, status, body) => {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify(body))
}

const readBody = async (req) => {
  let text = ''
  for await (const chunk of req) {
    text += chunk
    if (text.length > MAX_BODY) { return undefined }
  }
  try { return JSON.parse(text) } catch { return undefined }
}

const digest = (text) => createHash('sha256').update(text).digest()

const authorised = (req) => !TOKEN || timingSafeEqual(digest(req.headers.authorization ?? ''), digest(`Bearer ${TOKEN}`))

// A page the person has open can reach this address too, and with no token set nothing else would stop it. Browsers say
// where a request comes from; Events Graph's server is not a browser.
const fromProgram = (req) => {
  const { port } = server.address()
  return req.headers.origin === undefined && [`${HOST}:${port}`, `localhost:${port}`].includes(req.headers.host)
}

const answer = async (req, res) => {
  if (!fromProgram(req)) { return json(res, 403, { error: 'only programs on this computer may ask' }) }
  if (!URL.canParse(req.url, `http://${HOST}`)) { return json(res, 400, { error: 'no such address' }) }
  const path = new URL(req.url, `http://${HOST}`).pathname
  if (path === `${BASE}/health`) { return json(res, 200, { ok: true }) }
  if (!authorised(req)) { return json(res, 401, { error: 'unauthorised' }) }
  if (req.method === 'GET' && path === `${BASE}/manifest`) { return json(res, 200, manifest) }
  if (req.method === 'GET' && path === `${BASE}/contexts/${CONTEXT}/feed`) { return openFeed(req, res) }

  const actions = `${BASE}/contexts/${CONTEXT}/actions/`, intent = path.startsWith(actions) ? path.slice(actions.length) : ''
  if (req.method !== 'POST' || !Object.hasOwn(intents, intent)) { return json(res, 404, { error: 'no such address' }) }
  const body = await readBody(req)
  if (!body?.target) { return json(res, 400, { error: 'the body needs a target' }) }
  const result = await intents[intent](body.target, req.headers['idempotency-key'])
  return result ? json(res, 200, result) : json(res, 404, { error: 'no such service' })
}

const server = http.createServer((req, res) => {
  answer(req, res).catch((err) => {
    if (res.destroyed) { return }
    console.error(`The shop could not be asked: ${err.message}`)
    if (res.headersSent) { res.end() } else { json(res, 502, { error: 'the shop did not answer' }) }
  })
})

server.listen(PORT, HOST, () => console.log(`Shop oracle listening on http://${HOST}:${server.address().port}`))
