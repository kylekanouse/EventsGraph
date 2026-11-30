import { DetailsDocument, Manifest, OpenFeedAnswer, OpenFeedRequest, RunActionAnswer, RunActionRequest, checkParams } from '../../contract'
import { askable } from '../viewmodel/composition'
import { EntityRef, isNodeRef, refKey } from '../viewmodel/refs'
import type { LogEntry } from '../viewmodel/EventLog'
import { SceneCommands, clean, compactDetails } from '../viewmodel/sceneCommands'
import type { ResolvedToolCall, ToolExecutor, ToolOutcome, UndoRecord } from '../viewmodel/assistant/ports'

export interface AssistantToolDeps {
  commands: SceneCommands
  open(request: OpenFeedRequest): Promise<OpenFeedAnswer>
  runAction(request: RunActionRequest): Promise<RunActionAnswer>
  feed(): string | undefined
  manifests(): Manifest[]
  contextKey(): string | undefined
  now?: () => number
  sleep?: (ms: number) => Promise<void>
}

// The server's budget for the assistant's actions; pacing to it means reads wait rather than being refused.
export const READS_PER_SECOND: number = 2

export const READS_IN_FLIGHT: number = 2

const CONTEXT_WAIT_MS: number = 3000

const ok = (result: unknown, summary: string, undo?: UndoRecord): ToolOutcome => ({ ok: true, result, summary, ...(undo ? { undo } : {}) })

const refuse = (reason: string): ToolOutcome => ({ ok: false, reason })

type Listed = { id: string, label?: string, title?: string, [key: string]: unknown }

// A listed node with its id swapped for the assistant's handle.
const entityOf = (item: Listed, name: (ref: EntityRef) => string): Record<string, unknown> => {
  const { id, label, title, ...rest } = item
  return { entity: name({ node: id }), ...(label !== undefined ? { label: clean(label, 200) } : {}), ...(title !== undefined ? { title: clean(title, 200) } : {}), ...rest }
}

const describedScene = (scene: Record<string, unknown>, name: (ref: EntityRef) => string): Record<string, unknown> => {
  const { nodes, focused, worst, ...rest } = scene as { nodes?: Listed[], focused?: Listed | null, worst?: Listed[] }
  return {
    ...rest,
    focused: focused ? entityOf(focused, name) : null,
    ...(worst ? { worst: worst.map((item) => entityOf(item, name)) } : {}),
    nodes: (nodes ?? []).map((item) => entityOf(item, name)),
  }
}

const compactDocument = (details: DetailsDocument): unknown => details.sections.map((section) => {
  if ('fields' in section) { return { title: clean(section.title, 200), fields: section.fields.slice(0, 30).map((field) => ({ label: clean(field.label, 100), value: typeof field.value === 'string' ? clean(field.value, 500) : field.value, ...(field.unit ? { unit: field.unit } : {}) })) } }
  if ('table' in section) { return { title: clean(section.title, 200), columns: section.table.columns.map((c) => clean(c, 100)), rows: section.table.rows.slice(0, 20).map((row) => row.map((cell) => typeof cell === 'string' ? clean(cell, 200) : cell)) } }
  return { title: clean(section.title, 200), links: section.links.length }
})

const ATTRS_MAX: number = 8

const counted = (counts: Record<string, number>): Record<string, number> =>
  Object.fromEntries(Object.entries(counts).slice(0, 30).map(([kind, n]) => [clean(kind, 100), n]))

const shortValue = (value: unknown): unknown => typeof value === 'number' || typeof value === 'boolean' || value === null ? value : clean(typeof value === 'string' ? value : JSON.stringify(value), 120)

const logRow = (entry: LogEntry, at: number, name: (ref: EntityRef) => string): Record<string, unknown> => {
  const when = { at: new Date(entry.at).toISOString(), secondsAgo: Math.max(0, Math.round((at - entry.at) / 1000)) }
  if (entry.type !== 'activity') {
    return {
      ...when, type: entry.type, entity: name({ node: entry.node }),
      ...(entry.label ? { label: clean(entry.label, 200) } : {}),
      ...(entry.type === 'changed' ? { changes: entry.changes.slice(0, ATTRS_MAX).map((change) => ({ key: clean(change.key, 100), from: shortValue(change.from), to: shortValue(change.to) })) } : {}),
    }
  }
  const a = entry.activity
  const entities = a.node !== undefined
    ? { entity: name({ node: a.node }) }
    : { from: name({ node: a.source as string }), to: name({ node: a.target as string }), link: name({ link: { source: a.source as string, target: a.target as string } }) }
  const attrs = Object.entries(a.attrs ?? {}).slice(0, ATTRS_MAX)
  return {
    ...when, type: 'activity', kind: clean(a.kind, 100), ...entities,
    ...(entry.error ? { error: true } : {}),
    ...(a.magnitude !== undefined ? { magnitude: a.magnitude } : {}),
    ...(a.label ? { label: clean(a.label, 200) } : {}),
    ...(attrs.length ? { attrs: Object.fromEntries(attrs.map(([k, v]) => [clean(k, 100), shortValue(v)])) } : {}),
  }
}

/**
 * assistantTools
 *
 * @description The assistant's tool executor: each page tool through the scene command seam, each server tool
 *              through the viewer's own action path. Arguments arrive checked and with handles resolved; results go
 *              back compact, with entities named by handle. A view change reports the view before it, so it can be
 *              undone. Reads go as the assistant's, under its own budget, and only the server's own entities are asked
 *              of it.
 */

export const assistantTools = (deps: AssistantToolDeps): ToolExecutor => {

  const now = deps.now ?? Date.now
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  let inFlight = 0
  let lastRead = -Infinity

  const undoable = (call: ResolvedToolCall, label: string): UndoRecord => ({ callId: call.callId, label, snapshot: deps.commands.snapshot() })

  const read = async (call: ResolvedToolCall): Promise<ToolOutcome> => {
    const feed = deps.feed()
    if (!feed) { return refuse('no feed is open') }
    if (call.ref && !askable(call.ref)) { return refuse('that entity is the viewer\'s own data, which the server cannot be asked about') }
    if (inFlight >= READS_IN_FLIGHT) { return refuse(`at most ${READS_IN_FLIGHT} reads at a time`) }
    inFlight++
    try {
      const wait = lastRead + 1000 / READS_PER_SECOND - now()
      if (wait > 0) { await sleep(wait) }
      lastRead = now()
      const target = call.ref ? (isNodeRef(call.ref) ? { node: call.ref.node } : { link: { ...call.ref.link } }) : { scene: true as const }
      const answer = await deps.runAction({ feed, action: call.args.action as string, target, params: (call.args.params as Record<string, unknown>) ?? {}, by: 'assistant' })
      if (!answer.ok) { return refuse(answer.reason) }
      if (answer.result.type === 'details') { return ok({ sections: compactDocument(answer.result.details) }, `${call.args.action}: details`) }
      if (answer.result.type === 'delta') {
        const changed = answer.result.changed
        return ok({ changed }, `${call.args.action}: ${changed} ${changed === 1 ? 'change' : 'changes'} added to the viewer's scene`)
      }
      return ok({ message: clean(answer.result.text, 2000) }, `${call.args.action}: ${clean(answer.result.text, 200)}`)
    } finally {
      inFlight--
    }
  }

  const openContext = async (call: ResolvedToolCall): Promise<ToolOutcome> => {
    const oracle = call.args.oracle as string, contextId = call.args.context as string
    const manifest = deps.manifests().find((m) => m.oracle.id === oracle)
    const context = manifest?.contexts.find((c) => c.id === contextId)
    if (!manifest || !context) { return refuse(`no context ${oracle}/${contextId}`) }
    const params = checkParams(context.params, (call.args.params as Record<string, unknown>) ?? {})
    if (!params.ok) { return refuse(params.reason) }
    const key = `${oracle.toLowerCase()}/${contextId}`
    const answer = await deps.open({ oracle, context: contextId, params: params.params })
    if (!answer.ok) { return refuse(answer.reason) }
    for (const started = now(); deps.contextKey() !== key && now() - started < CONTEXT_WAIT_MS;) { await sleep(50) }
    return { ok: true, result: { opened: `${manifest.oracle.label}: ${context.label}` }, summary: `Opened ${manifest.oracle.label}: ${context.label}. Ask again about the new scene.`, endsConversation: true }
  }

  const run = async (call: ResolvedToolCall): Promise<ToolOutcome> => {
    const { commands } = deps
    const args = call.args
    switch (call.spec.id) {
      case 'describe_scene': {
        const scene = commands.describeScene({ kind: args.kind as string | undefined, limit: (args.limit as number | undefined) ?? 20 })
        return ok(describedScene(scene, call.name), 'described the scene')
      }
      case 'get_details': {
        const details = call.ref && commands.details(call.ref)
        return details ? ok(compactDetails(details, call.name), `details of ${call.name(details.ref)}`) : refuse('that entity is no longer in the scene')
      }
      case 'find': {
        const found = commands.find(args.query as string, (args.limit as number | undefined) ?? 8)
        return ok(found.map((hit) => ({ entity: call.name({ node: hit.id }), label: clean(hit.label ?? hit.id, 200), ...(hit.kind ? { kind: hit.kind } : {}) })), `${found.length} found`)
      }
      case 'query_scene': {
        const answer = commands.queryScene({ kind: args.kind as string, where: args.where as Record<string, string> | undefined, sort: args.sort as string | undefined, order: args.order as 'asc' | 'desc' | undefined, limit: (args.limit as number | undefined) ?? 10 })
        if (answer.unknownField) { return refuse(`no ${clean(args.kind, 100)} has the field ${clean(answer.unknownField.key, 100)}; its fields are ${answer.unknownField.fields.map((key) => clean(key, 100)).join(', ')}`) }
        const rows = answer.rows.map((row) => ({
          entity: call.name(row.ref),
          title: clean(row.title, 200),
          values: row.values.map((v) => ({ key: v.key, label: clean(v.label, 100), value: clean(v.value, 200), ...(v.unit ? { unit: v.unit } : {}) })),
        }))
        return ok({ total: answer.total, rows }, `${rows.length} of ${answer.total} ${String(args.kind)}`)
      }
      case 'recent_events': {
        const key = call.ref ? refKey(call.ref) : undefined
        const answer = commands.events({ key, kind: args.kind as string | undefined, type: args.entry as LogEntry['type'] | undefined, errors: args.errors as boolean | undefined, seconds: args.seconds as number | undefined, limit: (args.limit as number | undefined) ?? 20 })
        const at = now()
        const entries = answer.rows.map((entry) => logRow(entry, at, call.name))
        const result = {
          matched: answer.matched, held: answer.held,
          ...(answer.oldestAt !== undefined ? { oldestSecondsAgo: Math.max(0, Math.round((at - answer.oldestAt) / 1000)) } : {}),
          byKind: counted(answer.byKind),
          ...(args.kind !== undefined && !answer.kinds[args.kind as string] ? { kindsInLog: counted(answer.kinds) } : {}),
          entries,
        }
        return ok(result, `${entries.length} of ${answer.matched} entries`)
      }
      case 'list_sources':
        return ok(deps.manifests().map((manifest) => ({
          oracle: manifest.oracle.id, label: clean(manifest.oracle.label, 200),
          contexts: manifest.contexts.map((context) => ({
            context: context.id, label: clean(context.label, 200), params: context.params,
            reads: (context.actions ?? []).filter((action) => action.effect === 'read' && action.id !== 'describe').map((action) => ({ id: action.id, label: clean(action.label, 100), target: action.target })),
          })),
        })), 'listed the sources')
      case 'focus': {
        if (!call.ref) { return refuse('give a node or link') }
        const undo = undoable(call, `Focus ${call.name(call.ref)}`)
        const answer = commands.focus(call.ref)
        return answer.ok ? ok({ focused: call.name(call.ref) }, `focused ${call.name(call.ref)}`, undo) : refuse(answer.reason)
      }
      case 'filter_kinds': {
        const kinds = args.kinds as string[]
        const undo = undoable(call, kinds.length ? `Only ${kinds.join(', ')}` : 'All kinds')
        const shown = commands.filterKinds(kinds.length ? kinds : null)
        return ok(shown, kinds.length ? `showing only ${kinds.join(', ')}` : 'showing every kind', undo)
      }
      case 'choose_view': {
        const undo = undoable(call, `View ${String(args.view)}`)
        const answer = commands.chooseView(args.view as string)
        return answer.ok ? ok({ view: args.view }, `switched to the ${String(args.view)} view`, undo) : refuse(answer.reason)
      }
      case 'home':
        commands.home()
        return ok({ home: true }, 'moved the camera home')
      case 'run_read':
        return read(call)
      case 'open_context':
        return openContext(call)
      default:
        return refuse(`${call.spec.id} does not run in this viewer`)
    }
  }

  return {
    run: (call) => run(call),
    undo: (record) => { deps.commands.restore(record.snapshot) },
  }
}
