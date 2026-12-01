import {
  ActionDescriptor, ActionResult, CONTRACT_VERSION, EMPTY_PARAMS_SCHEMA, EncodingProfile, Link, Manifest, ManifestContext, ManifestSchema, Node,
  ParamsSchema, ParamsSchemaSchema,
} from '../../../contract'
import { Close, ControlDescriptor, OracleAdapter, PayloadSink, Subscriber } from '../OracleAdapter'

export interface ContextDefinition {
  id: string
  label: string
  streamable: boolean
  params?: ParamsSchema
  encoding?: EncodingProfile
  // Attrs keys this context sends, named or described; the feed boundary drops any other.
  fields?: ManifestContext['fields']
  kinds?: ManifestContext['kinds']
  views?: ManifestContext['views']
  // Each declared action with the code that answers it.
  actions?: Array<{ action: ActionDescriptor, run?(target: Node | Link | undefined, params: Record<string, unknown>, subscriber?: Subscriber): Promise<ActionResult> }>
  // Operator controls over the context's shared state; never in the manifest viewers read.
  controls?: Array<{ control: ControlDescriptor, run(params: Record<string, unknown>): Promise<string> }>
  open(params: Record<string, unknown>, sink: PayloadSink, subscriber?: Subscriber): Close | Promise<Close>
}

export interface OracleDefinition {
  id: string
  label: string
  description?: string
  contexts: ContextDefinition[]
}

/**
 * defineOracle
 *
 * @description An in-process oracle as plain data: its manifest is derived from the definition and checked once,
 *              when the module loads.
 */

export const defineOracle = (definition: OracleDefinition): OracleAdapter => {

  const manifest: Manifest = ManifestSchema.parse({
    contractVersion: CONTRACT_VERSION,
    oracle: { id: definition.id, label: definition.label, ...(definition.description ? { description: definition.description } : {}) },
    contexts: definition.contexts.map(({ open: _open, params, actions, controls: _controls, ...context }) => ({
      ...context,
      params: params ?? EMPTY_PARAMS_SCHEMA,
      ...(actions?.length ? { actions: actions.map(({ action }) => action) } : {}),
    })),
  })

  definition.contexts.forEach((context) => context.controls?.forEach(({ control }) => { if (control.params) { ParamsSchemaSchema.parse(control.params) } }))
  const contextOf = (id: string): ContextDefinition | undefined => definition.contexts.find((candidate) => candidate.id === id)

  return {
    id: definition.id,
    manifest: () => manifest,
    open: (context, params, sink, subscriber) => {
      const found = contextOf(context.id)
      if (!found) { throw new Error(`${definition.id} has no context ${context.id}`) }
      return found.open(params, sink, subscriber)
    },
    run: async (context, action, target, params, subscriber) => {
      const run = contextOf(context.id)?.actions?.find((entry) => entry.action.id === action.id)?.run
      if (!run) { throw new Error(`${definition.id} cannot run ${action.id} on ${context.id}`) }
      return run(target, params, subscriber)
    },
    controls: (context) => contextOf(context.id)?.controls?.map(({ control }) => control) ?? [],
    control: async (context, control, params) => {
      const run = contextOf(context.id)?.controls?.find((entry) => entry.control.id === control.id)?.run
      if (!run) { throw new Error(`${definition.id} has no control ${control.id} on ${context.id}`) }
      return run(params)
    },
  }
}
