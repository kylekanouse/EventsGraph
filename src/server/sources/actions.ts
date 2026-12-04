import { createHash } from 'crypto'
import {
  ActionCaller, ActionResult, ActionResultSchema, ConfirmTarget, EMPTY_PARAMS_SCHEMA, Intent, Link, ManifestContext, Node, RunIntentRequest, appliesTo, checkParams, renderConfirm,
} from '../../contract'
import { logger } from '../platform/logger'
import { SourcePolicy, payloadSchema } from './boundary'
import { applyFieldPolicy, declaredPolicy } from '../../compose/policy/fieldPolicy'
import { OracleAdapter } from './OracleAdapter'
import { applyUrlPolicy } from '../../compose/policy/urlPolicy'

export interface PreparedAction {
  effect: 'read' | 'write'
  // For a write: the text the person agrees to before it runs.
  confirm?: string
  run(signal?: AbortSignal, options?: { idempotencyKey?: string }): Promise<ActionResult>
}

export interface ActionCall {
  oracleId: string
  adapter: OracleAdapter
  policy: SourcePolicy
  // As served: in the current contract, its intents declared.
  context: ManifestContext
  request: RunIntentRequest
  target: Node | Link | undefined
  caller: { session: string, by: ActionCaller }
}

const targetType = (request: RunIntentRequest): 'node' | 'link' | 'scene' =>
  'node' in request.target ? 'node' : 'link' in request.target ? 'link' : 'scene'

// Only the operator can make an intent a write; a source cannot make one a read.
export const classify = (intent: Intent, policy: SourcePolicy): Intent['effect'] =>
  policy.actions?.write.includes(intent.intent) ? 'write' : intent.effect

/**
 * checkAction
 *
 * @description Whether an intent may run for this caller on this target: declared by the context, allowed by the
 *              operator, applying to the target, with params inside its schema. Throws the reason when it may not.
 */

export const checkAction = (call: ActionCall): { intent: Intent, effect: 'read' | 'write', params: Record<string, unknown> } => {

  const { policy, context, request, target } = call
  const intent = context.intents?.find((candidate) => candidate.intent === request.intent)
  if (!intent) { throw new Error(`${context.id} declares no intent ${request.intent}`) }

  const effect = classify(intent, policy)
  if (effect === 'navigate') { throw new Error('a navigate intent opens in the browser and never runs on the server') }
  if (effect === 'write') {
    if (call.caller.by === 'agent') { throw new Error(`${intent.intent} is a write, and agents never start a write`) }
    if (!policy.actions?.allowWrite?.includes(intent.intent)) { throw new Error(`${intent.intent} is a write, and the operator has not allowed it for this source`) }
  } else if (policy.actions && !policy.actions.allow.includes(intent.intent)) { throw new Error(`the operator has not allowed ${intent.intent} for this source`) }

  const kind = intent.target ?? 'node'
  if (kind !== targetType(request)) { throw new Error(`${intent.intent} runs on a ${kind}, not a ${targetType(request)}`) }
  if (!appliesTo(intent, kind, target as Record<string, unknown> | undefined)) { throw new Error(`${intent.intent} does not apply to this ${kind}`) }

  const params = checkParams(intent.params ?? EMPTY_PARAMS_SCHEMA, request.params)
  if (!params.ok) { throw new Error(params.reason) }

  if (!call.adapter.run) { throw new Error('this source cannot run intents') }

  return { intent, effect, params: params.params }
}

// The answer as a viewer may see it: within the contract and the policy's limits, the field policy applied to a
// delta, and no node url that is not http(s).
const checkResult = (raw: unknown, intent: Intent, call: ActionCall): ActionResult => {
  const checked = ActionResultSchema.safeParse(raw)
  if (!checked.success) { throw new Error(`the source answered outside the contract: ${checked.error.issues.slice(0, 3).map((i) => `${i.path.join('.')} ${i.message}`).join('; ')}`) }
  const result = checked.data
  // What a facts intent found joins the world; its answer to the asker is a line saying so.
  const expected = intent.result === 'facts' || intent.result === undefined ? 'message' : intent.result
  if (result.type !== expected) { throw new Error(`${intent.intent} should answer ${expected}, not ${result.type}`) }
  if (result.type !== 'delta') { return result }
  const payload = payloadSchema(call.policy.limits).safeParse({ type: 'delta', delta: result.delta })
  if (!payload.success || payload.data.type !== 'delta') { throw new Error('the delta is outside this source\'s limits') }
  const fields = call.policy.fieldPolicy ?? declaredPolicy(call.context.fields) ?? {}
  const { payload: safe } = applyUrlPolicy(applyFieldPolicy(payload.data, fields))
  return { type: 'delta', delta: safe.delta, ...(result.at ? { at: result.at } : {}) }
}

interface WriteAudit { confirmed: true, idempotencyKey?: string, confirmTextHash: string }

const audit = (call: ActionCall, effect: string, outcome: 'ok' | 'refused' | 'failed', started: number, reason?: string, write?: WriteAudit): void => {
  logger.info({
    audit: 'action',
    session: call.caller.session,
    by: call.caller.by,
    oracle: call.oracleId,
    context: call.context.id,
    feed: call.request.feed,
    intent: call.request.intent,
    effect,
    target: call.request.target,
    paramKeys: Object.keys(call.request.params || {}),
    outcome,
    ...(reason ? { reason } : {}),
    ...(write ?? {}),
    ms: Date.now() - started,
  }, 'intent')
}

/**
 * prepareAction
 *
 * @description The intent broker: decides what may run, as the feed boundary decides what may pass, and checks what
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

  const { intent, effect, params } = checked
  const confirm = effect === 'write' ? renderConfirm(intent, call.target as ConfirmTarget | undefined, params) : undefined
  return {
    effect,
    ...(confirm !== undefined ? { confirm } : {}),
    run: async (signal?: AbortSignal, options: { idempotencyKey?: string } = {}): Promise<ActionResult> => {
      const write: WriteAudit | undefined = confirm !== undefined
        ? { confirmed: true, ...(options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}), confirmTextHash: createHash('sha256').update(confirm).digest('hex') }
        : undefined
      try {
        const raw = await (call.adapter.run as NonNullable<OracleAdapter['run']>)(call.context, intent, call.target, params, {
          session: call.caller.session, feed: call.request.feed, by: call.caller.by, ...(signal ? { signal } : {}), ...(options.idempotencyKey ? { idempotencyKey: options.idempotencyKey } : {}),
        })
        if (signal?.aborted) { throw new Error('timed out') }
        const result = checkResult(raw, intent, call)
        audit(call, effect, 'ok', started, undefined, write)
        return result
      } catch (err) {
        audit(call, effect, 'failed', started, signal?.aborted ? 'timed out' : (err as Error).message, write)
        throw err
      }
    },
  }
}
