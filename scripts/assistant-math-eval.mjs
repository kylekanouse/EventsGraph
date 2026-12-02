#!/usr/bin/env node
// Live evaluation of the in-app assistant on exact mathematical questions, against a local model. Not part of CI: it
// needs a running Ollama.
//
//   node scripts/assistant-math-eval.mjs [--model gemma4:26b] [--trials 3] [--think] [--only divisors,prime] [--out report.json]
//
// The scene is the integers 2 to 400 with no exact facts in their fields, and the context's `factor` read answers
// from the number cloud's own domain functions. Each expected answer is computed by those same functions, and a run
// passes only when the model asked the read for the right number and its answer states the expected fact.

import { createServer } from 'vite'
import { fileURLToPath } from 'url'
import path from 'path'
import fs from 'fs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`)
  return at < 0 ? fallback : process.argv[at + 1]
}
const MODEL = arg('model', 'gemma4:26b')
const TRIALS = Number(arg('trials', '3'))
const THINK = process.argv.includes('--think')
const ONLY = arg('only', '')?.split(',').filter(Boolean)
const OUT = arg('out', '')
const OLLAMA = arg('ollama', 'http://127.0.0.1:11434')

const server = await createServer({ root, configFile: false, logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom', optimizeDeps: { noDiscovery: true, include: [] } })
const load = (file) => server.ssrLoadModule(file)

const { createAssistant } = await load('/src/client/app/assistant.ts')
const { default: ProviderDirectory } = await load('/src/client/assistant/directory.ts')
const { credentialStore } = await load('/src/client/assistant/credentials.ts')
const { default: Semantics } = await load('/src/client/viewmodel/Semantics.ts')
const { default: EventLog } = await load('/src/client/viewmodel/EventLog.ts')
const { buildDetails, buildOverview } = await load('/src/client/viewmodel/EntityDetails.ts')
const { availableActions } = await load('/src/client/viewmodel/actions.ts')
const { find } = await load('/src/client/viewmodel/find.ts')
const { queryScene } = await load('/src/client/viewmodel/sceneCommands.ts')
const { refKey } = await load('/src/client/viewmodel/refs.ts')
const integers = await load('/src/server/sources/inprocess/numbercloud/domain/integers.ts')
const { factorsText } = await load('/src/server/sources/inprocess/numbercloud/adapter/project.ts')
const { factor } = await load('/src/server/sources/inprocess/numbercloud/adapter/details.ts')
const { FACTOR } = await load('/src/server/sources/inprocess/numbercloud/manifest.ts')
const { CONTRACT_VERSION } = await load('/src/contract/index.ts')

const facts = (n) => { const f = integers.factorise(n); return { divisors: integers.divisorCount(f), sigma: integers.divisorSum(f), phi: integers.totient(f), factors: f, prime: integers.isPrime(n) } }

const context = {
  id: 'integers', label: 'Integers', streamable: false, params: { type: 'object', properties: {} },
  fields: { node: [{ key: 'value', label: 'Number', type: 'number', role: 'primary' }] },
  kinds: { node: [{ kind: 'Integer', label: 'Integer' }], link: [{ kind: 'divisor', label: 'is a multiple of', inverseLabel: 'divides' }] },
  intents: [FACTOR],
}
const manifests = [{ contractVersion: CONTRACT_VERSION, oracle: { id: 'numbers', label: 'Numbers' }, contexts: [context] }]

const world = () => {
  const nodes = [], links = []
  for (let n = 2; n <= 400; n++) {
    nodes.push({ id: String(n), kind: 'Integer', label: String(n), attrs: { value: n } })
    new Set(integers.factorise(n).map((f) => f.prime)).forEach((p) => { if (p !== n) { links.push({ source: String(n), target: String(n / p), kind: 'divisor' }) } })
  }
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const reader = {
    get size() { return byId.size },
    record: (id) => byId.get(id),
    linkRecord: (s, t) => links.find((l) => l.source === s && l.target === t),
    links: (id) => links.filter((l) => l.source === id || l.target === id).map((link) => ({ link, direction: link.source === id ? 'out' : 'in' })),
    neighbours: () => [],
    nodes: () => [...byId.values()].map((n) => ({ id: n.id, label: n.label, kind: n.kind, position: () => null, radius: () => 1 })),
    on: () => () => {},
  }
  const semantics = new Semantics(context)
  const log = new EventLog()
  const state = { selected: undefined, view: 'graph', calls: [] }
  const exists = (ref) => 'node' in ref ? byId.has(ref.node) : !!reader.linkRecord(ref.link.source, ref.link.target)
  const inputs = () => ({ reader, log, semantics, source: { oracle: 'Numbers', context: 'Integers' }, actions: (ref, record) => availableActions(context.intents, ref, record) })
  const commands = {
    resolveNode: (name) => byId.has(name) ? { ok: true, ref: { node: name } } : { ok: false, reason: `no node ${name}` },
    exists,
    focus: (ref) => { state.calls.push(['focus', ref]); state.selected = ref; return { ok: true } },
    filterKinds: () => ({ shown: 1, hidden: 0 }),
    chooseView: (id) => ({ ok: true, view: id }),
    setLayers: () => ({ ok: true }),
    home: () => {},
    describeScene: ({ limit = 50 }) => ({ nodeCount: byId.size, linkCount: links.length, kinds: { Integer: byId.size }, focused: null, nodes: [...byId.values()].slice(0, limit).map((n) => ({ id: n.id, label: n.label, kind: n.kind })), view: 'graph', views: [] }),
    details: (ref) => exists(ref) ? buildDetails(ref, inputs()) : undefined,
    find: (query, limit) => find(reader, query, limit),
    queryScene: (query) => queryScene(reader, semantics, query),
    events: () => ({ matched: 0, rows: [], byKind: {}, kinds: {}, held: 0 }),
    snapshot: () => ({ selected: state.selected, details: false, layers: { visible: {}, opacity: {}, min: {} }, view: state.view }),
    restore: (snapshot) => { state.selected = snapshot.selected },
  }
  return { byId, state, commands, inputs, semantics, log }
}

const asked = (state, n) => state.calls.some(([tool, request]) => tool === 'run_read' && request.intent === 'factor' && request.target.node === String(n))

const TASKS = [
  { id: 'divisors', question: 'How many divisors does 360 have?', check: ({ state, text }) => asked(state, 360) && new RegExp(`\\b${facts(360).divisors}\\b`).test(text) },
  { id: 'prime', question: 'Is 97 prime?', check: ({ state, text }) => asked(state, 97) && facts(97).prime && /\bprime\b/i.test(text) && !/not (a )?prime/i.test(text) },
  { id: 'factorisation', question: 'What is the prime factorisation of 84?', check: ({ state, text }) => asked(state, 84) && facts(84).factors.every(({ prime }) => text.includes(String(prime))) && text.length > 0 && !!factorsText(facts(84).factors) },
  { id: 'totient', question: 'How many numbers up to 36 share no factor with 36?', check: ({ state, text }) => asked(state, 36) && new RegExp(`\\b${facts(36).phi}\\b`).test(text) },
  { id: 'divisor-sum', question: 'What do the divisors of 28 add up to?', check: ({ state, text }) => asked(state, 28) && new RegExp(`\\b${facts(28).sigma}\\b`).test(text) },
]

const trial = async (task) => {
  const w = world()
  const assistant = createAssistant({
    commands: w.commands,
    directory: new ProviderDirectory(credentialStore(() => undefined), { ollamaUrl: OLLAMA, lmStudioUrl: 'http://127.0.0.1:9/v1/' }),
    open: async () => ({ ok: false, reason: 'not in this evaluation' }),
    runIntent: async (request) => {
      w.state.calls.push(['run_read', request])
      try { return { ok: true, result: factor(request.target.node) } } catch (err) { return { ok: false, reason: err.message } }
    },
    feed: () => 'f1',
    manifests: () => manifests,
    contextKey: () => 'numbers/integers',
    title: () => 'Numbers: Integers',
    semantics: () => w.semantics,
    views: () => ({ options: [], compass: false }),
    overview: () => buildOverview(w.inputs(), 10),
    legend: () => [],
    selected: () => w.state.selected,
    details: (ref) => buildDetails(ref, w.inputs()),
    entityTitle: (ref) => ref.node,
    kindsOff: () => [],
    activity: (ref) => Object.values(w.log.entity(refKey(ref)).counts).reduce((a, b) => a + b, 0),
    rate: () => ({ rate: 0, errors60s: 0 }),
    onContext: () => () => {},
    storage: () => undefined,
  })
  await assistant.refreshProviders()
  if (!assistant.connect(`ollama:${MODEL}`)) { throw new Error(`cannot use ollama:${MODEL}`) }
  let approved
  assistant.store.subscribe((state) => {
    if (state.approval && state.approval.callId !== approved) {
      approved = state.approval.callId
      queueMicrotask(() => assistant.approve(approved))
    }
  })
  const started = Date.now()
  const turn = await new Promise((resolve) => {
    const off = assistant.store.subscribe((state) => { if (!state.busy) { off(); resolve(state.turns.at(-1)) } })
    assistant.ask(task.question, { thinking: THINK })
  })
  const text = turn.parts.map((part) => part.type === 'text' ? part.text : part.title).join('')
  return { state: w.state, turn, text, ms: Date.now() - started }
}

const report = { model: MODEL, think: THINK, trials: TRIALS, startedAt: new Date().toISOString(), tasks: {} }
const version = await fetch(`${OLLAMA}/api/version`).then((response) => response.json()).catch((err) => {
  console.error(`Cannot reach Ollama at ${OLLAMA} (${err.cause?.code ?? err.message}). Start it, or pass --ollama <url>.`)
  return undefined
})
if (!version) { await server.close(); process.exit(2) }
try {
  report.ollama = version.version
  console.log(`Ollama ${version.version}, ${MODEL}, thinking ${THINK ? 'on' : 'off'}, ${TRIALS} trials per question`)
  for (const task of TASKS.filter((t) => !ONLY.length || ONLY.includes(t.id))) {
    const runs = []
    for (let i = 0; i < TRIALS; i++) {
      const result = await trial(task)
      let passed = false
      try { passed = !!task.check(result) } catch { passed = false }
      runs.push({ passed, ms: result.ms, status: result.turn.status, tools: result.turn.toolCalls.map((c) => `${c.tool}(${JSON.stringify(c.args)})=${c.status}`), text: result.text.slice(0, 300) })
      process.stdout.write(passed ? '.' : 'x')
    }
    const passed = runs.filter((r) => r.passed).length
    report.tasks[task.id] = { passed, of: TRIALS, rate: passed / TRIALS, medianMs: runs.map((r) => r.ms).sort((a, b) => a - b)[Math.floor(runs.length / 2)], runs }
    console.log(` ${task.id}: ${passed}/${TRIALS}`)
  }
} finally {
  await server.close()
}
const failing = Object.entries(report.tasks).filter(([, t]) => t.rate < 0.95)
report.pass = failing.length === 0
console.log(report.pass ? 'PASS: every question at 95% or more' : `FAIL: ${failing.map(([id, t]) => `${id} ${t.passed}/${t.of}`).join(', ')}`)
if (OUT) { fs.writeFileSync(OUT, JSON.stringify(report, null, 2)) }
process.exit(report.pass ? 0 : 1)
