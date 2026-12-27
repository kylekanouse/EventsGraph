// Runs the shop operations example: a small system that breaks, its oracle, and Events Graph showing it.
// Usage: npm run demo [-- --port 8050] [--no-build]
// Your own sources.json and .env are not changed. Ctrl+C stops everything this started.
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import net from 'node:net'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const args = process.argv.slice(2)
const at = args.indexOf('--port')
const PORT = at < 0 ? 8050 : Number(args[at + 1])
const SHOP_PORT = 8171
// The example's sources.json names this port.
const ORACLE_PORT = 8172
const START_TIMEOUT_MS = 30000
const STOP_TIMEOUT_MS = 5000

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const example = path.join(root, 'examples', 'shop-operations')
const running = new Set()
let stopping = false

const start = (name, file, params, { env = {}, stdout = 'ignore' } = {}) => {
  const child = spawn(process.execPath, [file, ...params], { cwd: root, stdio: ['ignore', stdout, 'inherit'], env: { ...process.env, ...env } })
  running.add(child)
  const ended = new Promise((resolve) => {
    child.once('error', resolve)
    child.once('exit', resolve)
  }).then(() => { running.delete(child) })
  return { name, child, ended }
}

const stop = async (code) => {
  if (stopping) { return }
  stopping = true
  const children = [...running]
  const gone = children.map((child) => new Promise((resolve) => child.once('exit', resolve)))
  children.forEach((child) => child.kill())
  const force = setTimeout(() => children.forEach((child) => child.kill('SIGKILL')), STOP_TIMEOUT_MS)
  await Promise.all(gone)
  clearTimeout(force)
  process.exit(code)
}

const fail = (message) => {
  if (stopping) { return new Promise(() => {}) }
  console.error(`\n${message}`)
  return stop(1)
}

const answers = (port, host) => new Promise((resolve) => {
  const socket = net.connect({ port, host })
  const done = (used) => { socket.destroy(); resolve(used) }
  socket.setTimeout(1000, () => done(false))
  socket.once('connect', () => done(true))
  socket.once('error', () => done(false))
})

// "localhost" can mean either address, and a program on the other one would answer in this one's place.
const inUse = async (port) => (await Promise.all(['127.0.0.1', '::1'].map((host) => answers(port, host)))).includes(true)

const build = async (name, file, params, env) => {
  const { child, ended } = start(name, file, params, { env })
  await ended
  if (child.exitCode !== 0) { await fail(`Building ${name} failed.`) }
}

const serve = async (name, file, params, ready, options) => {
  const { child, ended } = start(name, file, params, options)
  void ended.then(() => fail(`${name} stopped, so the demo is stopping too.`))
  const until = Date.now() + START_TIMEOUT_MS
  while (child.exitCode === null) {
    const answer = await fetch(ready, { signal: AbortSignal.timeout(1000) }).catch(() => undefined)
    if (answer?.ok) { return }
    if (Date.now() > until) { await fail(`${name} did not start within ${START_TIMEOUT_MS / 1000} s.`) }
    await new Promise((resolve) => setTimeout(resolve, 100))
  }
  await new Promise(() => {})
}

;['SIGINT', 'SIGTERM', 'SIGHUP'].forEach((signal) => process.on(signal, () => { void stop(0) }))

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) { await fail('--port needs a number from 1 to 65535.') }
for (const [port, name] of [[PORT, 'Events Graph'], [SHOP_PORT, 'the shop'], [ORACLE_PORT, 'the shop\'s oracle']]) {
  if (await inUse(port)) { await fail(`Port ${port} is in use, and ${name} needs it. Stop the program using it${port === PORT ? ', or choose another with: npm run demo -- --port 8060' : ''}.`) }
}

// These settings are for this run only, and win over the same names in src/server/.env. An empty host keeps the demo on
// this computer whatever that file says.
const token = randomBytes(24).toString('hex')
const settings = {
  PORT: String(PORT),
  EVENTSGRAPH_HOST: '',
  WS_URL: '',
  EVENTSGRAPH_SOURCES_FILE: path.join(example, 'sources.json'),
  SHOP_ORACLE_TOKEN: token,
  LOG_LEVEL: 'warn',
}

if (!args.includes('--no-build')) {
  console.log('Building the page and the server…')
  await Promise.all([
    build('the page', path.join(root, 'node_modules', 'vite', 'bin', 'vite.js'), ['build', '--logLevel', 'error'], settings),
    build('the server', path.join(root, 'node_modules', 'typescript', 'bin', 'tsc'), ['-p', 'tsconfig.server.json']),
  ])
}

await serve('The shop', path.join(example, 'system', 'server.mjs'), ['--port', String(SHOP_PORT)], `http://127.0.0.1:${SHOP_PORT}/services`)
await serve('The shop\'s oracle', path.join(example, 'oracle', 'server.mjs'), ['--port', String(ORACLE_PORT)], `http://127.0.0.1:${ORACLE_PORT}/eventsgraph/v2/health`, { env: { SHOP_URL: `http://127.0.0.1:${SHOP_PORT}`, SHOP_ORACLE_TOKEN: token } })
await serve('Events Graph', path.join(root, 'server', 'server', 'index.js'), [], `http://127.0.0.1:${PORT}/healthz`, { env: settings, stdout: 'inherit' })

console.log(`
The demo is running.

  Events Graph   http://localhost:${PORT}
  The shop       http://localhost:${SHOP_PORT}

1. Open Events Graph and press the button under "Start here".
2. A few seconds later a service crashes, and the services that need it suffer.
3. Find the crashed service, choose "Restart service" and agree. Watch the rest recover.

Ctrl+C stops all of it.
`)
