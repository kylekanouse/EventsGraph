import {
  ActionCaller, ActionDescriptor, ActionResult, ActionResultSchema, EMPTY_PARAMS_SCHEMA, Link, ManifestContext, Node, RunActionRequest, checkParams,
} from '../../contract'
import { logger } from '../platform/logger'
import { SourcePolicy, payloadSchema } from './boundary'
import { applyFieldPolicy, declaredPolicy } from '../../compose/policy/fieldPolicy'
import { OracleAdapter } from './OracleAdapter'
import { applyUrlPolicy } from '../../compose/policy/urlPolicy'

export interface PreparedAction {
  effect: 'read' | 'write'
  run(): Promise<ActionResult>
}

export interface ActionCall {
  oracleId: string
  adapter: OracleAdapter
  policy: SourcePolicy
  context: ManifestContext
  request: RunActionRequest
  target: Node | Link | undefined
  caller: { session: string, by: ActionCaller }
}

const valueAt = (entity: Record<string, unknown>, path: string): unknown =>
  path.startsWith('attrs.') ? (entity.attrs as Record<string, unknown> | undefined)?.[path.slice(6)] : entity[path]

const targetType = (request: RunActionRequest): ActionDescriptor['target'] =>
  'node' in request.target ? 'node' : 'link' in request.target ? 'link' : 'scene'

// Only the operator can make an action a write; a source cannot make one a read.
export const classify = (action: ActionDescriptor, policy: SourcePolicy): ActionDescriptor['effect'] =>
  policy.actions?.write.includes(action.id) ? 'write' : action.effect

/**
 * checkAction
 *
 * @description Whether an action may run for this caller on this target: declared by the context, allowed by the
 *              operator, matching the target, with params inside its schema. Throws the reason when it may not.
 */

export const checkAction = (call: ActionCall): { action: ActionDescriptor, effect: 'read' | 'write', params: Record<string, unknown> } => {

  const { policy, context, request, target } = call
  const action = context.actions?.find((candidate) => candidate.id === request.action)
  if (!action) { throw new Error(`${context.id} declares no action ${request.action}`) }

  const effect = classify(action, policy)
  if (effect === 'navigate') { throw new Error('a navigate action opens in the browser and never runs on the server') }
  if (effect === 'write') { throw new Error(`${action.id} is a write, and write actions are not enabled`) }
  if (policy.actions && !policy.actions.allow.includes(action.id)) { throw new Error(`the operator has not allowed ${action.id} for this source`) }

  if (action.target !== targetType(request)) { throw new Error(`${action.id} runs on a ${action.target}, not a ${targetType(request)}`) }
  const entity = (target || {}) as Record<string, unknown>
  if (action.match && !Object.entries(action.match).every(([path, value]) => valueAt(entity, path) === value)) {
    throw new Error(`${action.id} does not apply to this ${action.target}`)
  }

  const params = checkParams(action.params ?? EMPTY_PARAMS_SCHEMA, request.params)
  if (!params.ok) { throw new Error(params.reason) }

  if (!call.adapter.run) { throw new Error('this source cannot run actions') }

  return { action, effect, params: params.params }
}

// The answer as a viewer may see it: within the contract and the policy's limits, the field policy applied to a
// delta, and no node url that is not http(s).
const checkResult = (raw: unknown, action: ActionDescriptor, call: ActionCall): ActionResult => {
  const checked = ActionResultSchema.safeParse(raw)
  if (!checked.success) { throw new Error(`the source answered outside the contract: ${checked.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`) }
  const result = checked.data
  if (result.type !== action.result) { throw new Error(`${action.id} should answer ${action.result}, not ${result.type}`) }
  if (result.type !== 'delta') { return result }
  const payload = payloadSchema(call.policy.limits).safeParse({ type: 'delta', delta: result.delta })
  if (!payload.success || payload.data.type !== 'delta') { throw new Error('the delta is outside this source\'s limits') }
  const fields = call.policy.fieldPolicy ?? declaredPolicy(call.context.fields) ?? {}
  const { payload: safe } = applyUrlPolicy(applyFieldPolicy(payload.data, fields))
  return { type: 'delta', delta: safe.delta, ...(result.at ? { at: result.at } : {}) }
}

const audit = (call: ActionCall, effect: string, outcome: 'ok' | 'refused' | 'failed', started: number, reason?: string): void => {
  logger.info({
    audit: 'action',
    session: call.caller.session,
    by: call.caller.by,
    oracle: call.oracleId,
    context: call.context.id,
    feed: call.request.feed,
    action: call.request.action,
    effect,
    target: call.request.target,
    paramKeys: Object.keys(call.request.params || {}),
    outcome,
    ...(reason ? { reason } : {}),
    ms: Date.now() - started,
  }, 'action')
}

/**
 * prepareAction
 *
 * @description The action broker: decides what may run, as the feed boundary decides what may pass, and checks what
 *              comes back. Every attempt leaves one audit line; parameter keys are logged, never their values.
 */

export const prepareAction = (call: ActionCall): PreparedAction => {

  const started = Date.now()
  let checked: ReturnType<typeof checkAction>
  try {
    checked = checkAction(call)
  } catch (err) {
    audit(call, 'unknown', 'refused', started, (err as Error).message)
    throw err
  }

  const { action, effect, params } = checked
  return {
    effect,
    run: async (): Promise<ActionResult> => {
      try {
        const raw = await (call.adapter.run as NonNullable<OracleAdapter['run']>)(call.context, action, call.target, params, { session: call.caller.session, feed: call.request.feed, by: call.caller.by })
        const result = checkResult(raw, action, call)
        audit(call, effect, 'ok', started)
        return result
      } catch (err) {
        audit(call, effect, 'failed', started, (err as Error).message)
        throw err
      }
    },
  }
}
