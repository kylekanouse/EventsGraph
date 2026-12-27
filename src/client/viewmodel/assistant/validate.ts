import type { ToolSpec } from '../../../contract/tools'
import { EMPTY_PARAMS_SCHEMA, checkParams } from '../../../contract/params'
import { exampleParams } from './prompt'
import { EntityRef } from '../refs'
import type HandleTable from './handles'
import type { ContextCatalogue, SceneFacts } from './ports'

export type Checked = { ok: true, args: Record<string, unknown>, ref?: EntityRef } | { ok: false, reason: string }

export interface CheckScene {
  catalogue: ContextCatalogue
  facts: SceneFacts
  exists(ref: EntityRef): boolean
  actionsOf(ref: EntityRef): string[]
}

const list = (items: string[]): string => items.length ? items.join(', ') : 'none'

// Models send optional arguments as null or empty strings as often as they leave them out.
const tidy = (raw: unknown): unknown => {
  let value = raw
  if (typeof value === 'string') {
    try { value = JSON.parse(value) } catch { return raw }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) { return value ?? {} }
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).filter(([, v]) => v !== null && v !== ''))
}

const kindsOf = (scene: CheckScene): string[] => [...new Set([...scene.facts.overview.kinds.map((k) => k.kind), ...scene.catalogue.kinds.map((k) => k.kind)].filter(Boolean))]

// What a proposed write would change, however its arguments were written: the same action, target and effective params
// give the same key. It asks nothing of the scene, which may already have moved on.
export const proposalOf = (spec: ToolSpec, raw: unknown, catalogue: ContextCatalogue): Record<string, unknown> | undefined => {
  const parsed = spec.assistant?.input.safeParse(tidy(raw))
  if (!parsed?.success) { return undefined }
  const { action, node, link, params } = parsed.data as Record<string, unknown>
  const given = (params as Record<string, unknown> | undefined) ?? {}
  const checked = checkParams(catalogue.actions.find((candidate) => candidate.id === action)?.params ?? EMPTY_PARAMS_SCHEMA, given)
  return { action, node, link, params: checked.ok ? checked.params : given }
}

/**
 * checkToolCall
 *
 * @description A model's tool call checked before anything runs: the arguments against the contract, then handles,
 *              kinds, views, actions and contexts against the current scene. A refusal names what is allowed, so the
 *              model can try again.
 */

export const checkToolCall = (spec: ToolSpec, raw: unknown, handles: HandleTable, scene: CheckScene): Checked => {

  const input = spec.assistant?.input
  if (!input) { return { ok: false, reason: `${spec.id} is not offered here` } }
  const parsed = input.safeParse(tidy(raw))
  if (!parsed.success) {
    return { ok: false, reason: `the arguments do not fit ${spec.assistant?.name}: ${parsed.error.issues.slice(0, 3).map((issue) => `${issue.path.join('.') || 'input'} ${issue.message}`).join('; ')}` }
  }
  const args: Record<string, unknown> = { ...parsed.data }

  let ref: EntityRef | undefined
  let handle = ''
  for (const kind of ['node', 'link'] as const) {
    if (typeof args[kind] !== 'string') { continue }
    if (ref) { return { ok: false, reason: 'give node or link, not both' } }
    const found = handles.resolve(args[kind] as string, kind, scene.exists)
    if (!found.ok) { return found }
    ref = found.ref
    handle = args[kind] as string
    delete args[kind]
  }

  const kinds = kindsOf(scene)
  const knownKind = (kind: string): boolean => kinds.includes(kind)

  switch (spec.id) {
    case 'get_details':
    case 'focus':
      if (!ref) { return { ok: false, reason: 'give a node or link handle' } }
      break
    case 'describe_scene':
    case 'query_scene':
      if (typeof args.kind === 'string' && !knownKind(args.kind)) { return { ok: false, reason: `no kind ${args.kind}; the kinds are ${list(kinds)}` } }
      break
    case 'filter_kinds': {
      const unknown = (args.kinds as string[]).filter((kind) => !knownKind(kind))
      if (unknown.length) { return { ok: false, reason: `no kind ${unknown.join(', ')}; the kinds are ${list(kinds)}` } }
      break
    }
    case 'choose_view': {
      const views = scene.catalogue.views.map((view) => view.id)
      if (!views.includes(args.view as string)) { return { ok: false, reason: views.length ? `no view ${String(args.view)}; the views are ${list(views)}` : 'this context has no views to choose from' } }
      break
    }
    case 'run_read':
    case 'propose_write': {
      const effect = spec.id === 'run_read' ? 'read' : 'write', noun = effect === 'read' ? 'reads' : 'writes'
      const declared = scene.catalogue.actions.filter((candidate) => candidate.effect === effect)
      const action = scene.catalogue.actions.find((candidate) => candidate.id === args.action)
      if (action && action.effect !== effect) {
        return { ok: false, reason: effect === 'read' ? `${action.id} is a write: propose it with propose_write, and the viewer decides` : `${action.id} is a read: call run_read` }
      }
      if (!action) { return { ok: false, reason: declared.length ? `no ${effect} action ${String(args.action)}; the ${noun} are ${list(declared.map((a) => a.id))}` : `this context declares no ${noun}` } }
      const target = ref ? ('node' in ref ? 'node' : 'link') : 'scene'
      if (action.target !== target) { return { ok: false, reason: `${action.id} runs on ${action.target === 'scene' ? 'the whole scene, with no node or link' : `a ${action.target}; give its handle`}` } }
      if (ref && !scene.actionsOf(ref).includes(action.id)) {
        const offered = scene.actionsOf(ref).filter((id) => declared.some((a) => a.id === id))
        return { ok: false, reason: `${action.id} does not apply to ${handle}; ${offered.length ? `it offers ${list(offered)}` : `it offers no ${noun}`}` }
      }
      const schema = action.params ?? EMPTY_PARAMS_SCHEMA
      const params = checkParams(schema, (args.params as Record<string, unknown> | undefined) ?? {})
      if (!params.ok) { return { ok: false, reason: `${params.reason}. Call ${spec.id} with params: ${exampleParams(schema, undefined, [params.param])}` } }
      args.params = params.params
      break
    }
    case 'open_context': {
      const [oracle, context] = typeof args.oracle === 'string' && args.oracle.includes('/') ? args.oracle.split('/', 2) : [args.oracle, args.context]
      const listed = scene.catalogue.sources.find((source) => source.oracle === oracle && source.context === context)
      if (!listed) { return { ok: false, reason: `no context with oracle ${String(args.oracle)} and context ${String(args.context)}; give one of: ${scene.catalogue.sources.map((s) => `oracle ${s.oracle} with context ${s.context}`).join('; ')}` } }
      args.oracle = listed.oracle
      args.context = listed.context
      break
    }
  }

  return { ok: true, args, ...(ref ? { ref } : {}) }
}
