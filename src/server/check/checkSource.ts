import { ACTION_DEADLINE_MS, ActionResult, ActionTarget, EMPTY_PARAMS_SCHEMA, Gap, Intent, Link, ManifestContext, Node, Payload, appliesTo, checkParams } from '../../contract'
import { curationGaps, gapsOf } from '../../compose/gaps'
import OracleRegistry from '../sources/OracleRegistry'
import RemoteHttpSseOracle, { RemoteDeps } from '../sources/RemoteHttpSseOracle'
import { RemoteSourceConfigSchema } from '../sources/config'
import { BoundaryEvent, DEFAULT_POLICY } from '../sources/boundary'
import GraphState from '../session/GraphState'

const CHECKED: string = 'checked'

const REASONS_MAX: number = 5

export interface CheckOptions {
  baseUrl: string
  // The environment variable holding the source's bearer token.
  tokenEnv?: string
  // How long each context is followed for.
  seconds?: number
  readTimeoutMs?: number
  deps?: RemoteDeps
}

export interface ContextCheck {
  context: string
  streamable: boolean
  opened: boolean
  accepted: number
  refused: number
  // Over the boundary's rate limit.
  dropped: number
  ended?: 'complete' | 'error'
  reasons: string[]
  skipped?: string
}

export interface ReadCheck {
  context: string
  intent: string
  target: 'node' | 'link' | 'scene'
  outcome: 'ok' | 'refused' | 'skipped'
  result?: ActionResult['type']
  reason?: string
}

export interface SourceCheck {
  baseUrl: string
  reachable: boolean
  version?: string
  problems: string[]
  contexts: ContextCheck[]
  reads: ReadCheck[]
  gaps: Gap[]
  // 0 conforms, 1 something was refused, 2 the manifest could not be fetched.
  exit: 0 | 1 | 2
}

const followContext = async (registry: OracleRegistry, context: ManifestContext, seconds: number): Promise<{ check: ContextCheck, graph: GraphState }> => {
  const graph = new GraphState()
  const check: ContextCheck = { context: context.id, streamable: context.streamable, opened: false, accepted: 0, refused: 0, dropped: 0, reasons: [] }
  const note = (reason: string): void => { if (check.reasons.length < REASONS_MAX && !check.reasons.includes(reason)) { check.reasons.push(reason) } }
  let prepared
  try {
    prepared = await registry.prepare({ oracle: CHECKED, context: context.id, params: {} })
  } catch (err) {
    return { check: { ...check, skipped: `not opened with its defaults: ${(err as Error).message}` }, graph }
  }
  let finish: () => void = () => {}
  const finished = new Promise<void>((resolve) => { finish = resolve })
  const sink = (payload: Payload): void => {
    if (payload.type === 'complete') { check.ended = 'complete'; finish(); return }
    if (payload.type === 'error') { check.ended = 'error'; note(`error ${payload.code}: ${payload.message}`); finish(); return }
    const applied = payload.type === 'snapshot' ? graph.applySnapshot(payload.graph)
      : payload.type === 'delta' ? graph.applyDelta(payload.delta, payload.identity)
      : payload.type === 'activity' ? graph.checkActivity(payload.activity) : { ok: true as const }
    if (applied.ok) { check.accepted++ } else { check.refused++; note(`graph rules: ${applied.reason}`) }
  }
  const report = (event: BoundaryEvent): void => {
    if (event.type === 'invalid') { check.refused++; note(event.reason ?? 'outside the contract') }
    if (event.type === 'rateLimited') { check.dropped++ }
  }
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const close = await prepared.start(sink, report)
    check.opened = true
    await Promise.race([finished, new Promise<void>((resolve) => { timer = setTimeout(resolve, seconds * 1000) })])
    close()
  } catch (err) {
    note(`could not open: ${(err as Error).message}`)
  } finally {
    clearTimeout(timer)
  }
  return { check, graph }
}

const entityFor = (intent: Intent, kind: 'node' | 'link', graph: GraphState): Node | Link | undefined => {
  const { nodes, links } = graph.toGraph()
  return kind === 'node'
    ? nodes.find((node) => appliesTo(intent, 'node', node as Record<string, unknown>))
    : links.find((link) => appliesTo(intent, 'link', link as Record<string, unknown>))
}

const tryRead = async (registry: OracleRegistry, context: ManifestContext, intent: Intent, graph: GraphState | undefined, timeoutMs: number): Promise<ReadCheck> => {
  const kind = intent.target ?? 'node'
  const base = { context: context.id, intent: intent.intent, target: kind }
  if (intent.effect !== 'read') { return { ...base, outcome: 'skipped', reason: 'only reads are run' } }
  const params = checkParams(intent.params ?? EMPTY_PARAMS_SCHEMA, {})
  if (!params.ok) { return { ...base, outcome: 'skipped', reason: `no default for ${params.param}` } }
  const entity = kind === 'scene' || !graph ? undefined : entityFor(intent, kind, graph)
  if (kind !== 'scene' && !entity) { return { ...base, outcome: 'skipped', reason: `no ${intent.on ?? kind} it applies to arrived` } }
  const target: ActionTarget = kind === 'scene' ? { scene: true } : 'id' in (entity as Node) ? { node: (entity as Node).id } : { link: { source: (entity as Link).source, target: (entity as Link).target } }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const prepared = await registry.prepareAction({ oracleId: CHECKED, contextId: context.id }, { feed: 'check-source', intent: intent.intent, target, params: {} }, entity, { session: 'check-source', by: 'viewer' })
    const result = await prepared.run(controller.signal)
    return { ...base, outcome: 'ok', result: result.type }
  } catch (err) {
    return { ...base, outcome: 'refused', reason: controller.signal.aborted ? `no answer within ${Math.ceil(timeoutMs / 1000)} s` : (err as Error).message }
  } finally {
    clearTimeout(timer)
  }
}

/**
 * checkSource
 *
 * @description Checks a remote source the way the server reads it: its manifest through the adapter and the
 *              version upgrade, each context opened with its defaults through the feed boundary and the graph
 *              rules, each read run through the intent broker on the first entity it applies to, and the gaps the
 *              operator would see. Nothing here has rules of its own, so it cannot drift from the server.
 */

export const checkSource = async (options: CheckOptions): Promise<SourceCheck> => {
  const config = RemoteSourceConfigSchema.parse({ id: CHECKED, adapter: 'http-sse', baseUrl: options.baseUrl, ...(options.tokenEnv ? { authTokenEnv: options.tokenEnv } : {}) })
  const base = options.deps ?? { fetch: (input, init) => fetch(input, init), env: process.env }
  let reachable = false
  const deps: RemoteDeps = {
    env: base.env,
    fetch: async (input, init) => {
      const response = await base.fetch(input, init)
      if (String(input).endsWith('/eventsgraph/v2/manifest') && response.ok) { reachable = true }
      return response
    },
  }
  const adapter = new RemoteHttpSseOracle(config, deps)
  const registry = new OracleRegistry()
  registry.register(adapter, DEFAULT_POLICY)
  const empty = { baseUrl: options.baseUrl, contexts: [], reads: [], gaps: [] }

  await adapter.refresh()
  if (!reachable) { return { ...empty, reachable: false, problems: [adapter.lastError ?? 'no manifest'], exit: 2 } }
  const manifests = registry.listManifests()
  const version = adapter.manifest()?.contractVersion
  if (!manifests.length) { return { ...empty, reachable, ...(version ? { version } : {}), problems: [adapter.lastError ?? 'the manifest is outside the contract'], exit: 1 } }

  const contexts: ContextCheck[] = [], reads: ReadCheck[] = []
  for (const context of manifests[0].contexts) {
    const { check, graph } = await followContext(registry, context, options.seconds ?? 5)
    contexts.push(check)
    for (const intent of (context.intents ?? []).filter((candidate) => candidate.effect !== 'navigate')) {
      reads.push(await tryRead(registry, context, intent, check.skipped ? undefined : graph, options.readTimeoutMs ?? ACTION_DEADLINE_MS))
    }
  }

  const gaps = [...gapsOf(manifests), ...registry.droppedGaps(), ...curationGaps(manifests, registry.ontology())]
  const failed = contexts.some((check) => check.refused > 0 || check.ended === 'error' || (!check.opened && !check.skipped)) || reads.some((read) => read.outcome === 'refused')
  return { baseUrl: options.baseUrl, reachable, version: adapter.manifest()?.contractVersion, problems: [], contexts, reads, gaps, exit: failed ? 1 : 0 }
}

const gapLine = (gap: Gap): string => {
  const { kind, of, ...rest } = gap
  return `${kind} ${of}: ${JSON.stringify(rest)}`
}

export const formatCheck = (check: SourceCheck): string => {
  const lines = [`${check.baseUrl}`]
  if (!check.reachable) { return [...lines, `  unreachable: ${check.problems.join('; ')}`].join('\n') }
  lines.push(`  manifest: contract ${check.version ?? '?'}${check.problems.length ? `, refused: ${check.problems.join('; ')}` : ''}`)
  check.contexts.forEach((context) => {
    const head = context.skipped ? 'skipped' : `${context.opened ? 'opened' : 'not opened'}, ${context.accepted} accepted, ${context.refused} refused, ${context.dropped} dropped${context.ended ? `, ended with ${context.ended}` : ''}`
    lines.push(`  context ${context.context} (${context.streamable ? 'feed' : 'query'}): ${head}`)
    if (context.skipped) { lines.push(`    ${context.skipped}`) }
    context.reasons.forEach((reason) => lines.push(`    ${reason}`))
  })
  check.reads.forEach((read) => lines.push(`  read ${read.context}/${read.intent} on ${read.target}: ${read.outcome}${read.result ? `, answered ${read.result}` : ''}${read.reason ? ` (${read.reason})` : ''}`))
  check.gaps.forEach((gap) => lines.push(`  gap ${gapLine(gap)}`))
  lines.push(check.exit === 0 ? 'conforms' : 'does not conform')
  return lines.join('\n')
}
