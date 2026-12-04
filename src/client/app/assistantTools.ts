import { ConfirmResult, DetailsDocument, Manifest, OpenFeedAnswer, OpenFeedRequest, RunIntentAnswer, RunIntentRequest, checkParams } from '../../contract'
import { DECLINED } from '../viewmodel/actions'
import { askable } from '../viewmodel/composition'
import { EntityRef, isNodeRef, refKey } from '../viewmodel/refs'
import type { LogEntry } from '../viewmodel/EventLog'
import { SceneCommands, clean, compactDetails, compactEvents } from '../viewmodel/sceneCommands'
import type { ResolvedToolCall, ToolExecutor, ToolOutcome, UndoRecord } from '../viewmodel/assistant/ports'

export interface AssistantToolDeps {
  commands: SceneCommands
  open(request: OpenFeedRequest): Promise<OpenFeedAnswer>
  runIntent(request: RunIntentRequest): Promise<RunIntentAnswer>
  settle(confirm: ConfirmResult, label: string): Promise<RunIntentAnswer>
  cancel(token: string): void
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

/**
 * assistantTools
 *
 * @description The assistant's tool executor: each page tool through the scene command seam, each server tool
 *              through the viewer's own action path. Arguments arrive checked and with handles resolved; results go
 *              back compact, with entities named by handle. A view change reports the view before it, so it can be
 *              undone. Reads and writes go as the assistant's, under its own budget, and only the server's own entities
 *              are asked of it. A write it proposes runs only if the viewer agrees on the same card their own writes
 *              use; a read the server answers with a confirmation (the operator treats it as a write) is cancelled.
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
      const action = call.args.action as string
      const asked = await deps.runIntent({ feed, intent: action, target, params: (call.args.params as Record<string, unknown>) ?? {}, by: 'assistant' })
      if (asked.ok && asked.result.type === 'confirm' && call.spec.id !== 'propose_write') {
        deps.cancel(asked.result.token)
        return refuse(`${action} is a write here: propose it with propose_write, and the viewer decides`)
      }
      const label = clean(deps.manifests().flatMap((m) => m.contexts).flatMap((c) => c.intents ?? []).find((i) => i.intent === action)?.label ?? action, 100)
      const answer = asked.ok && asked.result.type === 'confirm' ? await deps.settle(asked.result, label) : asked
      if (!answer.ok && answer.reason === DECLINED) { return ok({ agreed: false }, `the viewer declined ${action}`) }
      if (!answer.ok) { return refuse(answer.reason) }
      if (answer.result.type === 'confirm') { return refuse('the server asked for a second confirmation') }
      if (call.spec.id === 'propose_write') { return ok({ agreed: true, ...(answer.result.type === 'message' ? { message: clean(answer.result.text, 2000) } : {}) }, `the viewer agreed to ${action}${answer.result.type === 'message' ? `: ${clean(answer.result.text, 200)}` : ''}`) }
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
        const kind = args.kind as string | undefined
        const answer = commands.events({ key, kind, type: args.entry as LogEntry['type'] | undefined, errors: args.errors as boolean | undefined, seconds: args.seconds as number | undefined, limit: (args.limit as number | undefined) ?? 20 })
        const result = compactEvents(answer, kind, now(), call.name)
        return ok(result, `${result.entries.length} of ${answer.matched} entries`)
      }
      case 'list_sources':
        return ok(deps.manifests().map((manifest) => ({
          oracle: manifest.oracle.id, label: clean(manifest.oracle.label, 200),
          contexts: manifest.contexts.map((context) => ({
            context: context.id, label: clean(context.label, 200), params: context.params,
            reads: (context.intents ?? []).filter((intent) => intent.effect === 'read' && intent.intent !== 'describe').map((intent) => ({ id: intent.intent, label: clean(intent.label, 100), target: intent.target ?? 'node', ...(intent.params ? { params: intent.params } : {}) })),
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
      case 'set_layers': {
        const change = { show: args.show as string[] | undefined, hide: args.hide as string[] | undefined, solo: args.solo as string | undefined }
        const undo = undoable(call, 'Layers')
        const answer = commands.setLayers(change)
        return answer.ok ? ok({ layers: change }, 'changed the layers', undo) : refuse(answer.reason)
      }
      case 'home':
        commands.home()
        return ok({ home: true }, 'moved the camera home')
      case 'run_read':
      case 'propose_write':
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
